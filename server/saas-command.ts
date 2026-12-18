import {
  DemoEnquiryModel,
  MenuItemModel,
  PlanRecommendationModel,
  QuotationModel,
  SaasCouponModel,
  SaasCouponRedemptionModel,
  SaasNotificationModel,
  SaasScheduledJobModel,
  SaasSubscriptionPaymentModel,
  SubscriptionHistoryModel,
  SubscriptionModel,
  TableModel,
  UserModel,
  VendorModel,
} from './models.js';
import {
  effectiveSubscriptionStatus,
  getVendorSubscription,
  getVendorUsageSummary,
  listFeatureDefinitions,
  listSubscriptionPlans,
  resolveEffectiveEntitlements,
} from './saas.js';
import { getVendorById, listVendors } from './store.js';
import { getRevenueSnapshot, listSubscriptionPayments } from './saas-revenue.js';
import { getVendorUsageDetail } from './usage.js';
import { listVendorRecommendations } from './saas-upgrade.js';
import { listQuotations } from './saas-quotations.js';
import { couponStats, listVendorCouponRedemptions } from './saas-coupons.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const DAY = 86400_000;

interface LatestSub {
  id: string;
  vendorId: string;
  planId?: string;
  status: string;
  effectiveStatus: string;
  billingInterval: string;
  paymentStatus: string;
  isTrial: boolean;
  isDemo: boolean;
  demoExpiresAt?: string;
  trialEndsAt?: string;
  currentPeriodEnd?: string;
  featureOverrides?: Record<string, { enabled?: boolean; limit?: number | 'unlimited' }>;
  limitOverrides?: Record<string, number | 'unlimited'>;
  createdAt: string;
}

interface LatestSubsResult {
  latest: LatestSub[];
  /** Raw lean docs (createdAt desc) — shared with the revenue snapshot so the
   *  subscriptions collection is scanned once per command-center request. */
  raw: AnyDoc[];
}

/** Latest subscription per vendor (same dedupe rule as entitlements/revenue). */
async function latestSubs(): Promise<LatestSubsResult> {
  const docs = (await SubscriptionModel.find({}).sort({ createdAt: -1, _id: -1 }).lean()) as AnyDoc[];
  const seen = new Set<string>();
  const out: LatestSub[] = [];
  for (const d of docs) {
    const vid = d.vendorId as string;
    if (seen.has(vid)) continue;
    seen.add(vid);
    const status = d.status as string;
    out.push({
      id: String(d._id),
      vendorId: vid,
      planId: d.planId,
      status,
      effectiveStatus: effectiveSubscriptionStatus({
        id: String(d._id), vendorId: vid, planId: d.planId, status: status as never,
        paymentStatus: d.paymentStatus, isTrial: Boolean(d.isTrial), isDemo: Boolean(d.isDemo),
        demoExpiresAt: d.demoExpiresAt, trialEndsAt: d.trialEndsAt, currentPeriodEnd: d.currentPeriodEnd,
        billingInterval: d.billingInterval, createdAt: d.createdAt, updatedAt: d.updatedAt,
      } as never) as string,
      billingInterval: (d.billingInterval as string) || 'monthly',
      paymentStatus: (d.paymentStatus as string) || 'manual',
      isTrial: Boolean(d.isTrial),
      isDemo: Boolean(d.isDemo),
      demoExpiresAt: d.demoExpiresAt,
      trialEndsAt: d.trialEndsAt,
      currentPeriodEnd: d.currentPeriodEnd,
      featureOverrides: d.featureOverrides,
      limitOverrides: d.limitOverrides,
      createdAt: d.createdAt,
    });
  }
  return { latest: out, raw: docs };
}

function withinDays(iso: string | undefined, days: number): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  const now = Date.now();
  return Number.isFinite(t) && t > now && t <= now + days * DAY;
}

// =========================================================================
// COMMAND CENTER — KPIs, pipeline, alerts, job health
// =========================================================================

export async function getCommandCenter() {
  const now = Date.now();
  // One subscriptions scan feeds BOTH the KPI dedupe and the revenue snapshot
  // (revenue formulas unchanged — same docs, same latest-wins dedupe).
  const subsP = latestSubs();
  const revenueP = subsP.then((s) => getRevenueSnapshot({ subscriptionDocs: s.raw }));
  const sevenDaysAgo = new Date(now - 7 * DAY).toISOString();
  const inSevenDays = new Date(now + 7 * DAY).toISOString();
  // Plan-limit usage counts for every subscribed vendor — chained off the same
  // subscription scan so it overlaps the rest of phase 1 (previously a
  // sequential second round of 3 aggregations).
  const usageBundleP = subsP.then(async ({ raw }) => {
    const vidList = [...new Set(raw.map((d) => d.vendorId as string).filter(Boolean))];
    const countByVendor = async (model: { aggregate: (p: unknown[]) => Promise<{ _id: string; n: number }[]> }, match: Record<string, unknown>) => {
      if (!vidList.length) return new Map<string, number>();
      const rows = await model.aggregate([
        { $match: { ...match, vendorId: { $in: vidList } } },
        { $group: { _id: '$vendorId', n: { $sum: 1 } } },
      ]);
      return new Map(rows.map((r) => [r._id, r.n]));
    };
    const [tables, staff, menu] = await Promise.all([
      countByVendor(TableModel as never, {}),
      countByVendor(UserModel as never, { role: 'staff' }),
      countByVendor(MenuItemModel as never, {}),
    ]);
    return { tables, staff, menu };
  });
  const [
    vendors, subsRes, enquiryStatus, openQuotations, couponStatsRes, recs, jobs, notifStatus,
    paymentAttention, couponsExpiring,
    vendorDocs, allPlans, featureDefs, revenue, usageBundle,
  ] = await Promise.all([
    VendorModel.countDocuments({}),
    subsP,
    // One round trip for every lead-status KPI (was 5 countDocuments).
    DemoEnquiryModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    // Open quotations drive pipeline counts + unique-customer count + expiry
    // alert in a single bounded query (was 4 countDocuments + 1 find).
    QuotationModel.find({ status: { $in: ['draft', 'sent', 'accepted'] } })
      .select({ status: 1, vendorId: 1, enquiryId: 1, validUntil: 1 })
      .limit(5000)
      .lean(),
    couponStats(),
    PlanRecommendationModel.countDocuments({ status: 'active' }),
    SaasScheduledJobModel.find({}).lean(),
    // One round trip for queued/failed notification counts.
    SaasNotificationModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    // One round trip for both payment-attention counts (was 2 countDocuments).
    SaasSubscriptionPaymentModel.aggregate<{ stalePending: { n: number }[]; failedRecent: { n: number }[] }>([
      {
        $facet: {
          stalePending: [
            { $match: { status: 'pending', createdAt: { $lt: sevenDaysAgo } } },
            { $count: 'n' },
          ],
          failedRecent: [
            { $match: { status: 'failed', updatedAt: { $gte: sevenDaysAgo } } },
            { $count: 'n' },
          ],
        },
      },
    ]).then((r) => r[0] || { stalePending: [], failedRecent: [] }),
    SaasCouponModel.countDocuments({
      isActive: true,
      expiresAt: { $gt: nowIso(), $lte: inSevenDays },
    }),
    listVendors(),
    listSubscriptionPlans({ includeArchived: true }),
    listFeatureDefinitions(),
    revenueP,
    usageBundleP,
  ]);

  const subs = subsRes.latest;

  // ---- derive counts that were previously separate queries ----
  const leadCount = (statuses: string[]) =>
    enquiryStatus.reduce((acc, r) => acc + (statuses.includes(r._id) ? r.n : 0), 0);
  const newLeads = leadCount(['new']);
  const followUpLeads = leadCount(['contacted', 'demo_scheduled']);
  const convertedLeads = leadCount(['converted']);
  const totalLeads = enquiryStatus.reduce((acc, r) => acc + r.n, 0);
  const openLeads = leadCount(['new', 'contacted', 'demo_scheduled', 'demo_completed']);

  const qByStatus = new Map<string, number>();
  const quoteCustomers = new Set<string>();
  let qExpired = 0;
  const nowMs = Date.now();
  for (const q of openQuotations as AnyDoc[]) {
    qByStatus.set(q.status, (qByStatus.get(q.status) || 0) + 1);
    quoteCustomers.add(q.vendorId || q.enquiryId || String(q._id));
    if ((q.status === 'sent' || q.status === 'accepted') && q.validUntil && Date.parse(q.validUntil) < nowMs) qExpired += 1;
  }
  const qCount = (s: string) => qByStatus.get(s) || 0;

  const notifs = new Map<string, number>();
  for (const r of notifStatus) notifs.set(r._id, r.n);

  const stalePending = paymentAttention?.stalePending?.[0]?.n || 0;
  const failedRecent = paymentAttention?.failedRecent?.[0]?.n || 0;

  // ---- subscription-derived counts ----
  const activeSubs = subs.filter((s) => s.effectiveStatus === 'active');
  const demoSubs = subs.filter((s) => s.isDemo && s.effectiveStatus === 'active');
  const payingSubs = activeSubs.filter((s) => !s.isDemo);
  const manualUnpaid = payingSubs.filter((s) => s.paymentStatus !== 'paid');
  const expiringDemos = demoSubs.filter((s) => withinDays(s.demoExpiresAt, 3));
  const expiringSubs = payingSubs.filter((s) => {
    const end = s.currentPeriodEnd || s.trialEndsAt;
    return withinDays(end, 7);
  });
  const renewing90 = payingSubs.filter((s) => withinDays(s.currentPeriodEnd, 90));

  // ---- vendors approaching plan limits (>=80% of a numeric limit) ----
  // Batched: plans + feature catalog are fetched once above; per-vendor
  // limits are computed in memory using the same rules as
  // resolveEffectiveEntitlements, and usage is counted via ONE $facet
  // aggregation — avoids ~4 queries per subscribed vendor.
  const limitAlerts: { vendorId: string; vendorName?: string; limitKey: string; used: number; limit: number }[] = [];
  const vendorNameMap = new Map(vendorDocs.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  const LIMIT_CHECK_VENDORS = 200;
  const limitSubs = payingSubs.slice(0, LIMIT_CHECK_VENDORS);

  const tablesUse = usageBundle.tables;
  const staffUse = usageBundle.staff;
  const menuUse = usageBundle.menu;
  const usageFor = (vid: string, key: string): number => {
    if (key === 'tables') return tablesUse.get(vid) ?? 0;
    if (key === 'staff_users') return staffUse.get(vid) ?? 0;
    if (key === 'menu_items') return menuUse.get(vid) ?? 0;
    if (key === 'branches' || key === 'restaurants') return 1; // constant, same as getVendorUsageSummary
    return 0;
  };

  const planById = new Map((allPlans as { id: string; features?: { featureId: string; enabled: boolean; limit?: number | 'unlimited' }[] }[]).map((p) => [p.id, p]));
  for (const sub of limitSubs) {
    const plan = sub.planId ? planById.get(sub.planId) : undefined;
    const assignments = new Map((plan?.features || []).map((a) => [a.featureId, a]));
    const limits: Record<string, number | 'unlimited'> = {};
    for (const def of featureDefs) {
      if (!def.active) continue;
      const a = assignments.get(def.id);
      const ov = sub.featureOverrides?.[def.key];
      const enabled = ov?.enabled ?? a?.enabled === true;
      if (!enabled) continue;
      const effLimit = ov?.limit !== undefined ? ov.limit : a?.limit;
      if (def.limitKey) limits[def.limitKey] = effLimit !== undefined ? effLimit : 'unlimited';
    }
    for (const [k, v] of Object.entries(sub.limitOverrides || {})) limits[k] = v;
    for (const [k, lim] of Object.entries(limits)) {
      if (typeof lim !== 'number' || lim <= 0) continue;
      const used = usageFor(sub.vendorId, k);
      if (used > 0 && used / lim >= 0.8) {
        limitAlerts.push({ vendorId: sub.vendorId, vendorName: vendorNameMap.get(sub.vendorId), limitKey: k, used, limit: lim });
      }
    }
  }

  // ---- pipeline ----
  const pipeline = {
    leads: openLeads,
    demos: demoSubs.length,
    quotations: quoteCustomers.size,
    subscriptions: payingSubs.length,
    renewals: renewing90.length,
  };

  // ---- alerts ----
  const alerts: AnyDoc[] = [];
  const push = (severity: string, kind: string, count: number, title: string, detail: string, tab: string) => {
    if (count > 0) alerts.push({ severity, kind, count, title, detail, tab });
  };
  push('critical', 'demos_expiring', expiringDemos.length, 'Demos expiring within 3 days', `${expiringDemos.length} demo account(s) expire soon.`, 'demos');
  push('critical', 'subs_expiring', expiringSubs.length, 'Subscriptions expiring within 7 days', `${expiringSubs.length} paid subscription(s) need renewal attention.`, 'subscriptions');
  const qExpiring = qCount('sent') + qCount('accepted');
  push('warning', 'quotations_expiring', qExpiring + qExpired, 'Quotations expiring or overdue', `${qExpired} past validity, ${qExpiring} open quotation(s).`, 'quotations');
  const failedJobs = (jobs as AnyDoc[]).filter((j) => j.status === 'failed' || (j.recentRuns || []).some((r: AnyDoc) => r.status === 'failed'));
  push('critical', 'jobs_failed', failedJobs.length, 'Scheduled jobs failing', `${failedJobs.length} SaaS maintenance job(s) in failed state.`, 'operations');
  push('warning', 'notifications_stuck', (notifs.get('queued') || 0) + (notifs.get('failed') || 0), 'Notifications queued or failed', `${notifs.get('queued') || 0} queued, ${notifs.get('failed') || 0} failed.`, 'operations');
  push('warning', 'plan_limits', limitAlerts.length, 'Vendors approaching plan limits', `${limitAlerts.length} vendor(s) at ≥80% of a plan limit.`, 'usage');
  push('info', 'upgrade_recommendations', recs, 'Active upgrade recommendations', `${recs} recommendation(s) awaiting review.`, 'suggestions');
  push('warning', 'payments_attention', stalePending + failedRecent, 'Payments needing attention', `${stalePending} pending >7d, ${failedRecent} failed in last 7d.`, 'revenue');
  push('info', 'coupons_expiring', couponsExpiring, 'Coupons expiring within 7 days', `${couponsExpiring} active coupon(s) expire soon.`, 'coupons');

  const severityOrder = { critical: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => severityOrder[a.severity as keyof typeof severityOrder] - severityOrder[b.severity as keyof typeof severityOrder]);

  // ---- job health ----
  const jobHealth = (jobs as AnyDoc[]).map((j) => ({
    jobKey: j.jobKey,
    status: j.status,
    lastRunAt: j.lastRunAt,
    lastFinishedAt: j.lastFinishedAt,
    lastError: j.lastError,
    recentRuns: (j.recentRuns || []).slice(-5).reverse(),
  }));

  return {
    kpis: {
      customers: {
        totalVendors: vendors,
        activeSubscribedVendors: payingSubs.length,
        activeDemoVendors: demoSubs.length,
        manualUnpaidSubscriptions: manualUnpaid.length,
      },
      pipeline: {
        newLeads,
        followUpLeads,
        convertedLeads,
        totalLeads,
        expiringDemos: expiringDemos.length,
        expiringSubscriptions: expiringSubs.length,
        pendingQuotations: qCount('draft') + qCount('sent'),
        acceptedQuotations: qCount('accepted'),
      },
      operations: {
        activeCoupons: couponStatsRes.active,
        activeUpgradeRecommendations: recs,
        failedScheduledJobs: failedJobs.length,
        queuedNotifications: notifs.get('queued') || 0,
        failedNotifications: notifs.get('failed') || 0,
      },
      financial: {
        contractedMrrPaise: revenue.contractedMrrPaise,
        contractedArrPaise: revenue.contractedArrPaise,
        netCollectedPaise: revenue.netCollectedPaise,
        projected30DaysPaise: revenue.projected30DaysPaise,
      },
    },
    salesPipeline: pipeline,
    alerts,
    jobHealth,
    limitAlerts: limitAlerts.slice(0, 20),
  };
}

// =========================================================================
// ACTIVITY FEED — merge-read from existing audit sources
// =========================================================================

interface ActivityEvent {
  id: string;
  type: 'lead' | 'demo' | 'subscription' | 'quotation' | 'payment' | 'coupon' | 'job' | 'system';
  at: string;
  approximate?: boolean;
  actorId?: string;
  vendorId?: string;
  vendorName?: string;
  label: string;
  detail?: string;
  tab: string;
}

const ACTIVITY_SOURCES: Record<string, number> = {
  enquiries: 120,
  subscriptions: 150,
  quotations: 120,
  payments: 120,
  redemptions: 60,
  jobs: 40,
};

export async function getActivityFeed(query: {
  type?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}) {
  const vendors = await listVendors();
  const vendorName = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  const events: ActivityEvent[] = [];

  const push = (e: ActivityEvent) => events.push(e);
  const vn = (id?: string) => (id ? vendorName.get(id) : undefined);

  // ---- leads: creation + status history + conversion ----
  const enquiries = (await DemoEnquiryModel.find({})
    .sort({ createdAt: -1 }).limit(ACTIVITY_SOURCES.enquiries)
    .select({ name: 1, restaurantName: 1, status: 1, statusHistory: 1, demoVendorId: 1, convertedSubscriptionId: 1, createdAt: 1, updatedAt: 1, leadSource: 1 })
    .lean()) as AnyDoc[];
  for (const e of enquiries) {
    const name = e.restaurantName || e.name || 'Lead';
    push({
      id: `lead-create-${e._id}`, type: 'lead', at: e.createdAt,
      vendorId: e.demoVendorId, vendorName: vn(e.demoVendorId),
      label: 'New lead', detail: `${name}${e.leadSource ? ` via ${e.leadSource}` : ''}`, tab: 'enquiries',
    });
    for (const h of (e.statusHistory || []) as AnyDoc[]) {
      if (!h?.at || !h?.status || h.status === 'new') continue;
      push({
        id: `lead-hist-${e._id}-${h.at}-${h.status}`, type: 'lead', at: h.at,
        vendorId: e.demoVendorId, vendorName: vn(e.demoVendorId),
        label: `Lead → ${String(h.status).replace(/_/g, ' ')}`, detail: name, tab: 'enquiries',
      });
    }
    // Conversion without a statusHistory entry (legacy rows)
    if (e.convertedSubscriptionId && !(e.statusHistory || []).some((h: AnyDoc) => h?.status === 'converted')) {
      push({
        id: `lead-conv-${e._id}`, type: 'lead', at: e.updatedAt, approximate: true,
        vendorId: e.demoVendorId, vendorName: vn(e.demoVendorId),
        label: 'Lead converted', detail: name, tab: 'enquiries',
      });
    }
  }

  // ---- subscription history: canonical source for sub lifecycle ----
  const hist = (await SubscriptionHistoryModel.find({})
    .sort({ createdAt: -1 }).limit(ACTIVITY_SOURCES.subscriptions)
    .lean()) as AnyDoc[];
  const ACTION_LABELS: Record<string, string> = {
    created: 'Subscription created', plan_changed: 'Plan changed', activated: 'Subscription activated',
    suspended: 'Subscription suspended', cancelled: 'Subscription cancelled', expired: 'Subscription expired',
    extended: 'Subscription extended', converted: 'Converted to subscription', trial: 'Trial started',
    // coupon_redeemed intentionally excluded — redemptions are the canonical source.
  };
  for (const h of hist) {
    if (h.action === 'coupon_redeemed') continue;
    push({
      id: `subhist-${h._id}`, type: h.action === 'expired' && h.notes?.includes('demo') ? 'demo' : 'subscription',
      at: h.createdAt, actorId: h.actorId, vendorId: h.vendorId, vendorName: vn(h.vendorId),
      label: ACTION_LABELS[h.action] || `Subscription ${String(h.action).replace(/_/g, ' ')}`,
      detail: h.notes, tab: 'subscriptions',
    });
  }

  // ---- quotations ----
  const quotes = (await QuotationModel.find({})
    .sort({ createdAt: -1 }).limit(ACTIVITY_SOURCES.quotations)
    .select({ quotationNumber: 1, clientName: 1, companyName: 1, status: 1, vendorId: 1, enquiryId: 1, createdAt: 1, sentAt: 1, acceptedAt: 1, convertedAt: 1, updatedAt: 1, finalAmountPaise: 1 })
    .lean()) as AnyDoc[];
  for (const q of quotes) {
    const name = q.companyName || q.clientName || q.quotationNumber;
    const base = { type: 'quotation' as const, vendorId: q.vendorId, vendorName: vn(q.vendorId), tab: 'quotations' };
    push({ ...base, id: `q-create-${q._id}`, at: q.createdAt, label: 'Quotation created', detail: `${q.quotationNumber} — ${name}` });
    if (q.sentAt) push({ ...base, id: `q-sent-${q._id}`, at: q.sentAt, label: 'Quotation sent', detail: q.quotationNumber });
    if (q.acceptedAt) push({ ...base, id: `q-acc-${q._id}`, at: q.acceptedAt, label: 'Quotation accepted', detail: `${q.quotationNumber} — ${name}` });
    if (q.convertedAt) push({ ...base, id: `q-conv-${q._id}`, at: q.convertedAt, label: 'Quotation converted', detail: `${q.quotationNumber} — ${name}` });
    if (['rejected', 'expired'].includes(q.status) && !q.acceptedAt && !q.convertedAt) {
      push({ ...base, id: `q-${q.status}-${q._id}`, at: q.updatedAt, approximate: true, label: `Quotation ${q.status}`, detail: q.quotationNumber });
    }
  }

  // ---- payments: expand the events audit trail ----
  const payments = (await SaasSubscriptionPaymentModel.find({})
    .sort({ createdAt: -1 }).limit(ACTIVITY_SOURCES.payments)
    .select({ vendorId: 1, subscriptionId: 1, amountPaise: 1, status: 1, events: 1, createdAt: 1 })
    .lean()) as AnyDoc[];
  const PAYMENT_LABELS: Record<string, string> = {
    created: 'Payment recorded', created_confirmed: 'Payment recorded (confirmed)',
    confirm: 'Payment confirmed', fail: 'Payment failed', refund: 'Payment refunded', void: 'Payment voided',
  };
  for (const p of payments) {
    const evts = (p.events && p.events.length ? p.events : [{ action: p.status === 'paid' ? 'created_confirmed' : 'created', at: p.createdAt }]) as AnyDoc[];
    for (const ev of evts.slice(0, 6)) {
      if (!ev?.at) continue;
      push({
        id: `pay-${p._id}-${ev.action}-${ev.at}`, type: 'payment', at: ev.at,
        actorId: ev.actorId, vendorId: p.vendorId, vendorName: vn(p.vendorId), tab: 'revenue',
        label: PAYMENT_LABELS[ev.action] || `Payment ${ev.action}`,
        detail: `₹${((p.amountPaise || 0) / 100).toLocaleString('en-IN')}${ev.note ? ` — ${ev.note}` : ''}`,
      });
    }
  }

  // ---- coupon redemptions (canonical; history coupon_redeemed excluded above) ----
  const redemptions = (await SaasCouponRedemptionModel.find({})
    .sort({ redeemedAt: -1 }).limit(ACTIVITY_SOURCES.redemptions)
    .lean()) as AnyDoc[];
  for (const r of redemptions) {
    push({
      id: `cpn-${r._id}`, type: 'coupon', at: r.redeemedAt || r.createdAt,
      vendorId: r.vendorId, vendorName: vn(r.vendorId), tab: 'coupons',
      label: 'Coupon redeemed', detail: `${r.code} — ₹${((r.discountAmountPaise || 0) / 100).toLocaleString('en-IN')} off`,
    });
  }

  // ---- scheduled job runs (failures + completions) ----
  const jobs = (await SaasScheduledJobModel.find({ 'recentRuns.0': { $exists: true } }).lean()) as AnyDoc[];
  for (const j of jobs) {
    for (const r of (j.recentRuns || []).slice(-ACTIVITY_SOURCES.jobs) as AnyDoc[]) {
      if (!r?.at) continue;
      push({
        id: `job-${j.jobKey}-${r.at}`, type: 'job', at: r.at,
        label: r.status === 'failed' ? 'Scheduled job failed' : 'Scheduled job completed',
        detail: j.jobKey + (r.error ? ` — ${r.error}` : ''), tab: 'operations',
      });
    }
  }

  // ---- merge, filter, paginate ----
  const fromMs = query.from ? Date.parse(query.from) : undefined;
  const toMs = query.to ? Date.parse(query.to) : undefined;
  let filtered = events.filter((e) => {
    const t = Date.parse(e.at);
    if (!Number.isFinite(t)) return false;
    if (query.type && e.type !== query.type) return false;
    if (fromMs !== undefined && t < fromMs) return false;
    if (toMs !== undefined && t > toMs + 86399_999) return false;
    return true;
  });
  filtered.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const page = Math.max(1, query.page || 1);
  const pageSize = Math.min(Math.max(query.pageSize || 25, 1), 100);
  const total = filtered.length;
  const items = filtered.slice((page - 1) * pageSize, page * pageSize);

  return { events: items, total, page, pageSize };
}

// =========================================================================
// OPERATIONS — scheduled job + notification monitoring (Phase 10 Stage 3)
// =========================================================================

/** All SaaS scheduled-job docs, bounded fields, for the operations console. */
export async function listScheduledJobs() {
  const docs = (await SaasScheduledJobModel.find({})
    .sort({ jobKey: 1 })
    .select({
      jobKey: 1, status: 1, lockedAt: 1, lockedBy: 1, attempts: 1,
      lastRunAt: 1, lastFinishedAt: 1, lastError: 1, lastResult: 1, recentRuns: 1,
      createdAt: 1, updatedAt: 1,
    })
    .lean()) as AnyDoc[];
  return docs.map((j) => ({
    jobKey: j.jobKey,
    status: j.status || 'idle',
    locked: Boolean(j.lockedAt),
    lockedBy: j.lockedBy,
    lockedAt: j.lockedAt,
    attempts: j.attempts || 0,
    lastRunAt: j.lastRunAt,
    lastFinishedAt: j.lastFinishedAt,
    lastError: j.lastError,
    lastResult: j.lastResult,
    recentRuns: (j.recentRuns || []).slice(-10).reverse(),
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
  }));
}

/** Aggregate health counts for the operations summary cards. */
export async function getOperationsSummary() {
  const [jobs, notifByStatus, notifByChannel, providerIssues] = await Promise.all([
    SaasScheduledJobModel.find({}).select({ jobKey: 1, status: 1, lockedAt: 1, recentRuns: 1 }).lean(),
    SaasNotificationModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    SaasNotificationModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$channel', n: { $sum: 1 } } },
    ]),
    SaasNotificationModel.countDocuments({
      status: 'skipped',
      reason: { $regex: 'provider_not_configured' },
    }),
  ]);

  const jobDocs = jobs as AnyDoc[];
  const byStatus: Record<string, number> = {};
  let locked = 0;
  let failing = 0;
  let healthy = 0;
  for (const j of jobDocs) {
    const s = j.status || 'idle';
    byStatus[s] = (byStatus[s] || 0) + 1;
    const isLocked = Boolean(j.lockedAt);
    const last = (j.recentRuns || []).slice(-1)[0];
    const isFailing = s === 'failed' || last?.status === 'failed';
    if (isLocked) locked += 1;
    if (isFailing) failing += 1;
    if (!isLocked && !isFailing) healthy += 1;
  }

  const notifications: Record<string, number> = {};
  for (const r of notifByStatus) notifications[r._id] = r.n;
  const channels: Record<string, number> = {};
  for (const r of notifByChannel) channels[r._id] = r.n;

  return {
    jobs: {
      total: jobDocs.length,
      byStatus,
      locked,
      failing,
      healthy,
    },
    notifications: {
      byStatus: notifications,
      byChannel: channels,
      providerNotConfigured: providerIssues,
      queued: notifications.queued || 0,
      failed: notifications.failed || 0,
      sent: notifications.sent || 0,
      skipped: notifications.skipped || 0,
    },
  };
}

// =========================================================================
// VENDOR 360 — scoped summary for the slide-over
// =========================================================================

export async function getVendorSummary(vendorId: string) {
  const vendor = await getVendorById(vendorId);
  if (!vendor) return null;

  const [subscription, usageSummary, usageDetail, recommendations, payments, quotations, history, redemptions, enquiries, plans] = await Promise.all([
    getVendorSubscription(vendorId),
    getVendorUsageSummary(vendorId),
    getVendorUsageDetail(vendorId, {}),
    listVendorRecommendations(vendorId),
    listSubscriptionPayments({ vendorId, pageSize: 10 }),
    listQuotations({ vendorId, limit: 20 }),
    SubscriptionHistoryModel.find({ vendorId }).sort({ createdAt: -1 }).limit(20).lean(),
    listVendorCouponRedemptions(vendorId),
    DemoEnquiryModel.find({ demoVendorId: vendorId })
      .sort({ createdAt: -1 }).limit(10)
      .select({ name: 1, restaurantName: 1, status: 1, leadSource: 1, createdAt: 1, convertedAt: 1 })
      .lean(),
    listSubscriptionPlans({ includeArchived: true }),
  ]);

  const plan = subscription?.planId ? plans.find((p) => p.id === subscription.planId) : undefined;
  const eff = await resolveEffectiveEntitlements(vendor).catch(() => null);

  return {
    vendor: {
      id: vendor.id,
      slug: vendor.slug,
      status: vendor.status,
      restaurantName: vendor.settings?.restaurantName,
      requiresSubscription: vendor.requiresSubscription,
      createdAt: vendor.createdAt,
    },
    subscription: subscription ? {
      ...subscription,
      planName: plan?.name,
      effectiveStatus: effectiveSubscriptionStatus(subscription),
    } : null,
    entitlements: eff ? { limits: eff.limits, features: eff.features } : null,
    usage: { summary: usageSummary, detail: usageDetail },
    currentPlanId: recommendations.currentPlanId,
    currentPlanName: recommendations.currentPlanName,
    recommendations: recommendations.recommendations,
    payments: payments.payments,
    quotations,
    history: (history as AnyDoc[]).map((h) => ({
      id: String(h._id), action: h.action, fromPlanId: h.fromPlanId, toPlanId: h.toPlanId,
      actorId: h.actorId, notes: h.notes, createdAt: h.createdAt,
    })),
    couponRedemptions: (redemptions as AnyDoc[]).slice(0, 10),
    enquiries: (enquiries as AnyDoc[]).map((e) => ({
      id: String(e._id), name: e.name, restaurantName: e.restaurantName, status: e.status,
      leadSource: e.leadSource, createdAt: e.createdAt, convertedAt: e.convertedAt,
    })),
  };
}
