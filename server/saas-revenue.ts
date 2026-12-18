import {
  SaasSubscriptionPaymentModel,
  SubscriptionModel,
} from './models.js';
import { listSubscriptionPlans } from './saas.js';
import { getVendorById, listVendors } from './store.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// =========================================================================
// SAAS REVENUE & MRR ANALYTICS (Module 9.8)
//
// THREE SEPARATE CONCEPTS — never mixed:
//   1. Collected revenue  — verified `paid` rows in saasSubscriptionPayments.
//   2. Contracted MRR     — normalized recurring value of eligible active
//      subscriptions (contract value, NOT proof of cash collection).
//   3. Projected revenue  — expected future renewal charges.
//
// paymentStatus 'manual'/'unpaid' never counts as collected revenue.
// Coupon redemption / quotation acceptance never create payments.
// =========================================================================

const INTERVAL_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  annual: 12,
  // one_time → excluded from MRR entirely
};

function toSub(doc: AnyDoc) {
  return {
    id: String(doc._id),
    vendorId: doc.vendorId as string,
    planId: doc.planId as string | undefined,
    status: doc.status as string,
    billingInterval: (doc.billingInterval as string) || 'monthly',
    paymentStatus: doc.paymentStatus as string,
    isTrial: Boolean(doc.isTrial),
    isDemo: Boolean(doc.isDemo),
    currentPeriodEnd: doc.currentPeriodEnd as string | undefined,
    createdAt: doc.createdAt as string,
    recurringAmountPaise: doc.recurringAmountPaise as number | undefined,
    finalAmountPaise: doc.finalAmountPaise as number | undefined,
    couponCode: doc.couponCode as string | undefined,
  };
}

/**
 * Latest subscription per vendor (assignSubscription appends; entitlements
 * already treat latest-wins, so revenue must dedupe the same way).
 */
async function latestSubscriptionsPerVendor(): Promise<ReturnType<typeof toSub>[]> {
  const docs = (await SubscriptionModel.find({}).sort({ createdAt: -1, _id: -1 }).lean()) as AnyDoc[];
  return dedupeLatestSubscriptions(docs);
}

/** Latest-wins dedupe shared by the DB fetch and prefetched doc lists. */
function dedupeLatestSubscriptions(docs: AnyDoc[]): ReturnType<typeof toSub>[] {
  const seen = new Set<string>();
  const out: ReturnType<typeof toSub>[] = [];
  for (const d of docs) {
    const vid = d.vendorId as string;
    if (seen.has(vid)) continue;
    seen.add(vid);
    out.push(toSub(d));
  }
  return out;
}

/** Recurring per-interval charge in paise. Priority: stored recurring → coupon-final → plan price. */
async function recurringFor(sub: ReturnType<typeof toSub>, planPricePaise?: number): Promise<number | undefined> {
  if (typeof sub.recurringAmountPaise === 'number' && sub.recurringAmountPaise > 0) return sub.recurringAmountPaise;
  if (typeof sub.finalAmountPaise === 'number' && sub.finalAmountPaise > 0 && sub.couponCode) return sub.finalAmountPaise;
  if (planPricePaise && planPricePaise > 0) return planPricePaise;
  return undefined;
}

/** MRR-eligible: latest sub, active, not demo, not trial, has a plan or explicit recurring amount. */
function mrrEligible(sub: ReturnType<typeof toSub>): boolean {
  return sub.status === 'active' && !sub.isDemo && !sub.isTrial && INTERVAL_MONTHS[sub.billingInterval] !== undefined;
}

// =========================================================================
// COLLECTED REVENUE — verified paid ledger rows only
// =========================================================================

function effectivePaidDate(p: AnyDoc): number {
  // Rule: paymentDate (admin-declared billing date) → confirmedAt → createdAt.
  return Date.parse(p.paymentDate || p.confirmedAt || p.createdAt || '') || 0;
}

export async function getCollectedRevenue(query: {
  from?: string; to?: string; vendorId?: string; planId?: string;
  method?: string; status?: string; limit?: number;
}) {
  const filter: AnyDoc = {};
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.status) filter.status = query.status;
  if (query.method) filter.paymentMethod = query.method;
  const payments = (await SaasSubscriptionPaymentModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(query.limit || 500, 2000))
    .lean()) as AnyDoc[];

  // Enrich with vendor names + plan ids.
  const vendors = await listVendors();
  const vendorMap = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  const subs = await latestSubscriptionsPerVendor();
  const subMap = new Map(subs.map((s) => [s.id, s]));
  const plans = await listSubscriptionPlans();
  const planMap = new Map(plans.map((p) => [p.id, p]));
  if (query.planId) {
    // planId filter applies via the linked subscription.
    const subIds = new Set(subs.filter((s) => s.planId === query.planId).map((s) => s.id));
    // payments reference subscriptionId — keep only payments for those subs
    // plus payments whose vendor's latest sub matches (renewals on older sub ids).
    const vendorIds = new Set(subs.filter((s) => s.planId === query.planId).map((s) => s.vendorId));
    return buildCollected(payments.filter((p) => subIds.has(p.subscriptionId) || vendorIds.has(p.vendorId)), vendorMap, subMap, planMap, query);
  }
  return buildCollected(payments, vendorMap, subMap, planMap, query);
}

function buildCollected(
  payments: AnyDoc[],
  vendorMap: Map<string, string>,
  subMap: Map<string, ReturnType<typeof toSub>>,
  planMap: Map<string, AnyDoc>,
  query: { from?: string; to?: string }
) {
  const fromMs = query.from ? Date.parse(query.from) : undefined;
  const toMs = query.to ? Date.parse(query.to) : undefined;
  const inRange = (p: AnyDoc) => {
    const t = effectivePaidDate(p);
    if (!t) return false;
    if (fromMs !== undefined && t < fromMs) return false;
    if (toMs !== undefined && t > toMs + 86399_999) return false; // `to` is inclusive by day
    return true;
  };

  // Reconciliation rule (Module 9.8 correction):
  //   gross receipts = paid + refunded rows (a refunded payment WAS received)
  //   refunds        = refunded rows, attributed to the REFUND date
  //   net collected  = gross receipts − refunds
  // Pending/failed/voided never contribute.
  const paid = payments.filter((p) => p.status === 'paid' && inRange(p));
  // Refunds are attributed to the REFUND date (refundedAt), not the original
  // payment date — a refund can land in a different month/period.
  const refundTs = (p: AnyDoc) => Date.parse(p.refundedAt || '') || effectivePaidDate(p);
  const inRefundRange = (p: AnyDoc) => {
    const t = refundTs(p);
    if (!t) return false;
    if (fromMs !== undefined && t < fromMs) return false;
    if (toMs !== undefined && t > toMs + 86399_999) return false;
    return true;
  };
  const refunded = payments.filter((p) => p.status === 'refunded' && inRefundRange(p));
  const received = payments.filter((p) => (p.status === 'paid' || p.status === 'refunded') && inRange(p));
  const sum = (rows: AnyDoc[]) => rows.reduce((a, p) => a + (p.amountPaise || 0), 0);

  const gross = sum(received);
  const refunds = sum(refunded);

  const startOfMonth = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const now = new Date();
  const thisMonthStart = startOfMonth(now);
  const prevMonthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const byMethod: Record<string, number> = {};
  const byPlan: Record<string, { name: string; amountPaise: number; count: number }> = {};
  const monthly: Record<string, number> = {};
  let currentMonth = 0, previousMonth = 0, today = 0;

  // Gross receipts by method/plan/month (paid + refunded rows).
  for (const p of received) {
    const t = effectivePaidDate(p);
    byMethod[p.paymentMethod || 'other'] = (byMethod[p.paymentMethod || 'other'] || 0) + (p.amountPaise || 0);
    const sub = subMap.get(p.subscriptionId);
    const plan = sub?.planId ? planMap.get(sub.planId) : undefined;
    const planKey = sub?.planId || 'custom';
    const planName = plan?.name || (sub?.planId ? sub.planId : 'Custom / manual');
    byPlan[planKey] = byPlan[planKey] || { name: planName, amountPaise: 0, count: 0 };
    byPlan[planKey].amountPaise += p.amountPaise || 0;
    byPlan[planKey].count += 1;
    const monthKey = new Date(t).toISOString().slice(0, 7);
    monthly[monthKey] = (monthly[monthKey] || 0) + (p.amountPaise || 0);
    if (t >= thisMonthStart) currentMonth += p.amountPaise || 0;
    else if (t >= prevMonthStart) previousMonth += p.amountPaise || 0;
    if (t >= todayStart) today += p.amountPaise || 0;
  }
  // Subtract refunds in the month they actually occurred → net monthly series.
  let refundsThisMonth = 0;
  for (const p of refunded) {
    const t = refundTs(p);
    if (t >= thisMonthStart) refundsThisMonth += p.amountPaise || 0;
    const monthKey = new Date(t).toISOString().slice(0, 7);
    monthly[monthKey] = (monthly[monthKey] || 0) - (p.amountPaise || 0);
  }

  const rows = payments.map((p) => {
    const sub = subMap.get(p.subscriptionId);
    const plan = sub?.planId ? planMap.get(sub.planId) : undefined;
    return {
      id: String(p._id),
      vendorId: p.vendorId,
      vendorName: vendorMap.get(p.vendorId) || p.vendorId,
      subscriptionId: p.subscriptionId,
      planId: sub?.planId,
      planName: plan?.name || (sub?.planId ? sub.planId : 'Custom / manual'),
      quotationId: p.quotationId,
      amountPaise: p.amountPaise,
      currency: p.currency || 'INR',
      paymentMethod: p.paymentMethod || 'other',
      paymentReference: p.paymentReference,
      status: p.status,
      effectiveDate: new Date(effectivePaidDate(p)).toISOString(),
      paymentDate: p.paymentDate,
      confirmedAt: p.confirmedAt,
      confirmedBy: p.confirmedBy,
      refundedAt: p.refundedAt,
      refundedBy: p.refundedBy,
      notes: p.notes,
      idempotencyKey: p.idempotencyKey,
      createdBy: p.createdBy,
      events: p.events || [],
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });

  return {
    summary: {
      totalCollectedPaise: gross,
      currentMonthPaise: currentMonth,
      previousMonthPaise: previousMonth,
      todayPaise: today,
      refundsPaise: refunds,
      refundsThisMonthPaise: refundsThisMonth,
      netCollectedPaise: gross - refunds,
      paidCount: paid.length,
      refundedCount: refunded.length,
    },
    byMethod,
    byPlan: Object.values(byPlan).sort((a, b) => b.amountPaise - a.amountPaise),
    monthly: Object.entries(monthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, amountPaise]) => ({ month, amountPaise })),
    payments: rows,
    totalPayments: rows.length,
  };
}

// =========================================================================
// CONTRACTED MRR
// =========================================================================

type SubRow = ReturnType<typeof toSub>;
type PlanMap = Map<string, AnyDoc>;
type VendorMap = Map<string, string>;

async function computeContractedMrr(subs: SubRow[], planMap: PlanMap, vendorMap: VendorMap) {
  let totalMrrPaise = 0;
  let paidSubs = 0;
  let manualSubs = 0;
  const byPlan: Record<string, { name: string; mrrPaise: number; count: number }> = {};
  const byInterval: Record<string, { mrrPaise: number; count: number; amountPaise: number }> = {};
  const contributing: AnyDoc[] = [];

  for (const sub of subs) {
    if (!mrrEligible(sub)) continue;
    const plan = sub.planId ? planMap.get(sub.planId) : undefined;
    const intervalPrice = plan?.prices?.[sub.billingInterval as keyof NonNullable<typeof plan>['prices']];
    const planPricePaise = intervalPrice ? Math.round(intervalPrice * 100) : undefined;
    const recurring = await recurringFor(sub, planPricePaise);
    if (!recurring || recurring <= 0) continue;
    const months = INTERVAL_MONTHS[sub.billingInterval];
    const mrr = Math.round(recurring / months); // integer paise, half-up per subscription
    totalMrrPaise += mrr;
    if (sub.paymentStatus === 'paid') paidSubs += 1; else manualSubs += 1;
    const planKey = sub.planId || 'custom';
    byPlan[planKey] = byPlan[planKey] || { name: plan?.name || 'Custom / manual', mrrPaise: 0, count: 0 };
    byPlan[planKey].mrrPaise += mrr;
    byPlan[planKey].count += 1;
    byInterval[sub.billingInterval] = byInterval[sub.billingInterval] || { mrrPaise: 0, count: 0, amountPaise: 0 };
    byInterval[sub.billingInterval].mrrPaise += mrr;
    byInterval[sub.billingInterval].count += 1;
    byInterval[sub.billingInterval].amountPaise += recurring;
    contributing.push({
      subscriptionId: sub.id,
      vendorId: sub.vendorId,
      vendorName: vendorMap.get(sub.vendorId) || sub.vendorId,
      planId: sub.planId,
      planName: plan?.name || 'Custom / manual',
      billingInterval: sub.billingInterval,
      recurringAmountPaise: recurring,
      mrrPaise: mrr,
      paymentStatus: sub.paymentStatus,
      couponCode: sub.couponCode,
      currentPeriodEnd: sub.currentPeriodEnd,
    });
  }

  return {
    totalMrrPaise,
    arrPaise: totalMrrPaise * 12,
    activePaidSubscriptions: paidSubs,
    activeManualSubscriptions: manualSubs,
    contributingCount: contributing.length,
    byPlan: Object.entries(byPlan)
      .map(([planId, v]) => ({ planId, ...v }))
      .sort((a, b) => b.mrrPaise - a.mrrPaise),
    byInterval: Object.entries(byInterval)
      .map(([interval, v]) => ({ interval, ...v }))
      .sort((a, b) => b.mrrPaise - a.mrrPaise),
    subscriptions: contributing.sort((a, b) => b.mrrPaise - a.mrrPaise),
  };
}

export async function getContractedMrr() {
  const [subs, plans, vendors] = await Promise.all([
    latestSubscriptionsPerVendor(),
    listSubscriptionPlans(),
    listVendors(),
  ]);
  const planMap = new Map(plans.map((p) => [p.id, p]));
  const vendorMap = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  return computeContractedMrr(subs, planMap, vendorMap);
}

// =========================================================================
// PROJECTED REVENAL — upcoming renewal charges (NOT collected/contracted MRR)
// =========================================================================

async function computeProjectedRevenue(subs: SubRow[], planMap: PlanMap, vendorMap: VendorMap, horizon: number, now: number) {
  const until = now + horizon * 86400_000;

  const buckets = { d7: 0, d30: 0, d90: 0 };
  const rows: AnyDoc[] = [];
  for (const sub of subs) {
    if (!mrrEligible(sub) || !sub.currentPeriodEnd) continue;
    const endMs = Date.parse(sub.currentPeriodEnd);
    if (!Number.isFinite(endMs) || endMs <= now || endMs > until) continue;
    const plan = sub.planId ? planMap.get(sub.planId) : undefined;
    const intervalPrice = plan?.prices?.[sub.billingInterval as keyof NonNullable<typeof plan>['prices']];
    const planPricePaise = intervalPrice ? Math.round(intervalPrice * 100) : undefined;
    const recurring = await recurringFor(sub, planPricePaise);
    if (!recurring || recurring <= 0) continue;
    const daysAway = Math.ceil((endMs - now) / 86400_000);
    if (daysAway <= 7) buckets.d7 += recurring;
    if (daysAway <= 30) buckets.d30 += recurring;
    if (daysAway <= 90) buckets.d90 += recurring;
    rows.push({
      subscriptionId: sub.id,
      vendorId: sub.vendorId,
      vendorName: vendorMap.get(sub.vendorId) || sub.vendorId,
      planName: plan?.name || 'Custom / manual',
      billingInterval: sub.billingInterval,
      amountPaise: recurring, // full interval charge, not normalized
      daysUntilRenewal: daysAway,
      renewalDate: sub.currentPeriodEnd,
      paymentStatus: sub.paymentStatus,
    });
  }
  rows.sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);
  return { horizonDays: horizon, next7DaysPaise: buckets.d7, next30DaysPaise: buckets.d30, next90DaysPaise: buckets.d90, renewals: rows };
}

export async function getProjectedRevenue(days = 30) {
  const horizon = Math.min(Math.max(days, 1), 365);
  const [subs, plans, vendors] = await Promise.all([
    latestSubscriptionsPerVendor(),
    listSubscriptionPlans(),
    listVendors(),
  ]);
  const planMap = new Map(plans.map((p) => [p.id, p]));
  const vendorMap = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  return computeProjectedRevenue(subs, planMap, vendorMap, horizon, Date.now());
}

/**
 * Single-fetch financial snapshot for dashboards (Phase 10 command center).
 * Fetches payments/subscriptions/plans/vendors ONCE and reuses the exact same
 * buildCollected / MRR / projection computations — identical results to the
 * individual Module 9.8 endpoints, without triplicating the queries.
 */
export async function getRevenueSnapshot(opts?: { subscriptionDocs?: AnyDoc[] }) {
  const [payments, subs, plans, vendors] = await Promise.all([
    SaasSubscriptionPaymentModel.find({}).sort({ createdAt: -1 }).limit(500).lean() as Promise<AnyDoc[]>,
    opts?.subscriptionDocs
      ? Promise.resolve(dedupeLatestSubscriptions(opts.subscriptionDocs))
      : latestSubscriptionsPerVendor(),
    listSubscriptionPlans(),
    listVendors(),
  ]);
  const planMap = new Map(plans.map((p) => [p.id, p]));
  const vendorMap = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  const subMap = new Map(subs.map((s) => [s.id, s]));
  const collected = buildCollected(payments as AnyDoc[], vendorMap, subMap, planMap, {});
  const mrr = await computeContractedMrr(subs, planMap, vendorMap);
  const projected = await computeProjectedRevenue(subs, planMap, vendorMap, 30, Date.now());
  return {
    netCollectedPaise: collected.summary.netCollectedPaise,
    contractedMrrPaise: mrr.totalMrrPaise,
    contractedArrPaise: mrr.arrPaise,
    projected30DaysPaise: projected.next30DaysPaise,
  };
}

// =========================================================================
// TRENDS — collected monthly + approximate MRR per month-end
// =========================================================================

export async function getRevenueTrends(months = 12) {
  const m = Math.min(Math.max(months, 3), 36);
  const now = new Date();
  const collected = await getCollectedRevenue({ limit: 2000 });
  const collectedByMonth = new Map(collected.monthly.map((x) => [x.month, x.amountPaise]));

  // Approximate historical MRR: for each month-end, take each vendor's latest
  // subscription created on/before that date and apply CURRENT eligibility
  // fields (status/recurring). Documented approximation — subscription docs
  // don't carry a full status timeline.
  const allSubs = (await SubscriptionModel.find({}).sort({ createdAt: 1 }).lean()) as AnyDoc[];
  const byVendor = new Map<string, AnyDoc[]>();
  for (const s of allSubs) {
    const arr = byVendor.get(s.vendorId as string) || [];
    arr.push(s);
    byVendor.set(s.vendorId as string, arr);
  }
  const plans = await listSubscriptionPlans();
  const planMap = new Map(plans.map((p) => [p.id, p]));

  const series: { month: string; collectedPaise: number; mrrPaise: number }[] = [];
  for (let i = m - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const monthEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59)).getTime();
    const monthKey = d.toISOString().slice(0, 7);
    let mrr = 0;
    for (const [, vendorSubs] of byVendor) {
      // latest sub created on/before monthEnd
      let latest: AnyDoc | undefined;
      for (const s of vendorSubs) {
        const c = Date.parse(s.createdAt as string);
        if (Number.isFinite(c) && c <= monthEnd) latest = s; else break;
      }
      if (!latest) continue;
      const sub = toSub(latest);
      if (!mrrEligible(sub)) continue;
      const plan = sub.planId ? planMap.get(sub.planId) : undefined;
      const intervalPrice = plan?.prices?.[sub.billingInterval as keyof NonNullable<typeof plan>['prices']];
      const planPricePaise = intervalPrice ? Math.round(intervalPrice * 100) : undefined;
      const recurring = await recurringFor(sub, planPricePaise);
      if (!recurring || recurring <= 0) continue;
      mrr += Math.round(recurring / INTERVAL_MONTHS[sub.billingInterval]);
    }
    series.push({ month: monthKey, collectedPaise: collectedByMonth.get(monthKey) || 0, mrrPaise: mrr });
  }
  return { months: series };
}

// =========================================================================
// PAYMENT LEDGER — admin-managed, Super Admin only at the route layer
// =========================================================================

export interface PaymentInput {
  vendorId: string;
  subscriptionId: string;
  quotationId?: string;
  amountPaise: number;
  currency?: string;
  paymentMethod?: string;
  paymentReference?: string;
  paymentDate?: string;
  notes?: string;
  idempotencyKey: string;
  /** When true the payment is recorded directly as verified 'paid'. */
  confirm?: boolean;
}

const PAYMENT_METHODS = new Set(['cash', 'upi', 'bank_transfer', 'card', 'other']);

export async function createSubscriptionPayment(
  input: PaymentInput,
  actorId?: string
): Promise<{ payment?: AnyDoc; error?: string }> {
  if (!input.vendorId?.trim() || !input.subscriptionId?.trim()) return { error: 'vendorId and subscriptionId are required.' };
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) return { error: 'amountPaise must be a positive integer.' };
  const idem = (input.idempotencyKey || '').trim();
  if (!idem || idem.length > 200) return { error: 'idempotencyKey is required (max 200 chars).' };
  if (input.paymentMethod && !PAYMENT_METHODS.has(input.paymentMethod)) return { error: 'Invalid paymentMethod.' };
  if (input.paymentDate && Number.isNaN(Date.parse(input.paymentDate))) return { error: 'paymentDate must be a valid date.' };

  // The subscription must exist and belong to the claimed vendor.
  const subDoc = (await SubscriptionModel.findById(input.subscriptionId).lean()) as AnyDoc;
  if (!subDoc) return { error: 'Subscription not found.' };
  if (subDoc.vendorId !== input.vendorId) return { error: 'Subscription does not belong to this vendor.' };
  const vendor = await getVendorById(input.vendorId);
  if (!vendor) return { error: 'Vendor not found.' };

  const now = nowIso();
  const confirmed = input.confirm === true;
  const doc = {
    _id: newId('spay'),
    vendorId: input.vendorId,
    subscriptionId: input.subscriptionId,
    quotationId: input.quotationId,
    amountPaise: input.amountPaise,
    currency: (input.currency || 'INR').toUpperCase(),
    paymentMethod: input.paymentMethod || 'other',
    paymentReference: input.paymentReference?.trim() || undefined,
    status: confirmed ? 'paid' : 'pending',
    paymentDate: input.paymentDate || undefined,
    confirmedAt: confirmed ? now : undefined,
    confirmedBy: confirmed ? actorId : undefined,
    notes: input.notes?.trim() || undefined,
    idempotencyKey: idem,
    createdBy: actorId,
    events: [
      { action: confirmed ? 'created_confirmed' : 'created', actorId, at: now, note: input.notes?.trim() || undefined },
    ],
    createdAt: now,
    updatedAt: now,
  };
  try {
    await SaasSubscriptionPaymentModel.create(doc);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { error: 'Duplicate payment: idempotencyKey already used.' };
    throw e;
  }
  return { payment: { ...doc, id: doc._id } };
}

const ALLOWED_TRANSITIONS: Record<string, Set<string>> = {
  pending: new Set(['paid', 'failed', 'voided']),
  paid: new Set(['refunded']),
  failed: new Set(['voided']),
  refunded: new Set(),
  voided: new Set(),
};

export async function transitionSubscriptionPayment(
  id: string,
  action: 'confirm' | 'fail' | 'refund' | 'void',
  actorId?: string,
  note?: string
): Promise<{ payment?: AnyDoc; error?: string }> {
  const doc = (await SaasSubscriptionPaymentModel.findById(id).lean()) as AnyDoc;
  if (!doc) return { error: 'Payment not found.' };
  const status = doc.status as string;
  const target = action === 'confirm' ? 'paid' : action === 'fail' ? 'failed' : action === 'refund' ? 'refunded' : 'voided';
  if (!ALLOWED_TRANSITIONS[status]?.has(target)) {
    return { error: `Cannot ${action} a ${status} payment.` };
  }
  const now = nowIso();
  const $set: AnyDoc = { status: target, updatedAt: now };
  if (target === 'paid') { $set.confirmedAt = now; $set.confirmedBy = actorId; }
  if (target === 'refunded') { $set.refundedAt = now; $set.refundedBy = actorId; }
  const res = await SaasSubscriptionPaymentModel.updateOne(
    { _id: id, status }, // optimistic concurrency: only transition from the seen status
    {
      $set,
      $push: { events: { action, actorId, at: now, note: note?.trim() || undefined } },
    }
  );
  if (res.modifiedCount === 0) return { error: 'Payment status changed concurrently; retry.' };
  const updated = (await SaasSubscriptionPaymentModel.findById(id).lean()) as AnyDoc;
  return { payment: { ...updated, id: String(updated._id) } };
}

export async function listSubscriptionPayments(query: {
  status?: string; vendorId?: string; subscriptionId?: string; q?: string;
  from?: string; to?: string; page?: number; pageSize?: number;
}) {
  const filter: AnyDoc = {};
  if (query.status) filter.status = query.status;
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.subscriptionId) filter.subscriptionId = query.subscriptionId;
  if (query.q?.trim()) {
    const safe = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { paymentReference: new RegExp(safe, 'i') },
      { idempotencyKey: new RegExp(safe, 'i') },
      { vendorId: new RegExp(safe, 'i') },
    ];
  }
  if (query.from || query.to) {
    const range: AnyDoc = {};
    if (query.from) range.$gte = query.from;
    if (query.to) range.$lte = query.to + 'T23:59:59.999Z';
    filter.$or = [{ paymentDate: range }, { createdAt: range }];
    if (query.q?.trim()) {
      // q already set an $or — combine carefully
      const qOr = filter.$or as AnyDoc[];
      delete filter.$or;
      filter.$and = [{ $or: qOr }, { $or: [{ paymentDate: range }, { createdAt: range }] }];
    }
  }
  const page = Math.max(1, query.page || 1);
  const pageSize = Math.min(Math.max(query.pageSize || 25, 1), 100);
  const [docs, total] = await Promise.all([
    SaasSubscriptionPaymentModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    SaasSubscriptionPaymentModel.countDocuments(filter),
  ]);
  const vendors = await listVendors();
  const vendorMap = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName || v.id]));
  const subs = await latestSubscriptionsPerVendor();
  const subMap = new Map(subs.map((s) => [s.id, s]));
  const plans = await listSubscriptionPlans();
  const planMap = new Map(plans.map((p) => [p.id, p]));
  return {
    payments: (docs as AnyDoc[]).map((p) => {
      const sub = subMap.get(p.subscriptionId);
      const plan = sub?.planId ? planMap.get(sub.planId) : undefined;
      return {
        id: String(p._id),
        vendorId: p.vendorId,
        vendorName: vendorMap.get(p.vendorId) || p.vendorId,
        subscriptionId: p.subscriptionId,
        planId: sub?.planId,
        planName: plan?.name || (sub?.planId ? sub.planId : 'Custom / manual'),
        quotationId: p.quotationId,
        amountPaise: p.amountPaise,
        currency: p.currency || 'INR',
        paymentMethod: p.paymentMethod || 'other',
        paymentReference: p.paymentReference,
        status: p.status,
        effectiveDate: new Date(effectivePaidDate(p)).toISOString(),
        paymentDate: p.paymentDate,
        confirmedAt: p.confirmedAt,
        confirmedBy: p.confirmedBy,
        refundedAt: p.refundedAt,
        refundedBy: p.refundedBy,
        notes: p.notes,
        idempotencyKey: p.idempotencyKey,
        createdBy: p.createdBy,
        events: p.events || [],
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
    total,
    page,
    pageSize,
  };
}
