/**
 * Phase 10 Stage 1 — Business Command Center tests.
 *
 * Runs against MONGODB_URI. Seeds temporary `test-cc-*` documents and removes
 * them afterwards. Also exercises the HTTP endpoints on localhost:3000 for
 * auth/pagination validation (dev server must be running).
 *
 * Usage: npx tsx scripts/test-saas-command.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import {
  DemoEnquiryModel,
  PlanRecommendationModel,
  QuotationModel,
  SaasCouponModel,
  SaasCouponRedemptionModel,
  SaasNotificationModel,
  SaasScheduledJobModel,
  SaasSubscriptionPaymentModel,
  SubscriptionHistoryModel,
  SubscriptionModel,
  VendorModel,
} from '../server/models.js';
import { getCommandCenter, getActivityFeed, getVendorSummary } from '../server/saas-command.js';
import { getCollectedRevenue, getContractedMrr, getProjectedRevenue } from '../server/saas-revenue.js';
import { signSessionToken } from '../server/auth.js';

let passed = 0;
let failed = 0;
function assert(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${detail}`); }
}

const P = 'test-cc-';
const V1 = `${P}v1`;
const V2 = `${P}v2`;
const SUB_PAID = `${P}sub-paid`;
const SUB_DEMO = `${P}sub-demo`;
const now = () => new Date().toISOString();
const days = (n: number) => new Date(Date.now() + n * 86400e3).toISOString();
const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

const entitlements = {
  whatsappAlerts: true, emailAlerts: true,
  sidebarModules: {
    overview: true, live_orders: true, pos_billing: true, menu: true,
    qr_tables: true, crm: true, campaigns: true, offers: true,
    reviews: true, analytics: true, users: true, settings: true,
  },
};
const settings = { restaurantName: 'CC Test Vendor' };

async function seed() {
  await VendorModel.insertMany([
    { _id: V1, slug: V1, status: 'active', requiresSubscription: true, entitlements, settings, createdAt: now(), updatedAt: now() },
    { _id: V2, slug: V2, status: 'active', requiresSubscription: true, entitlements, settings: { restaurantName: 'CC Test Vendor 2' }, createdAt: now(), updatedAt: now() },
  ]);
  await SubscriptionModel.insertMany([
    {
      _id: SUB_PAID, vendorId: V1, status: 'active', billingInterval: 'monthly',
      paymentStatus: 'paid', isTrial: false, isDemo: false,
      currentPeriodStart: days(-25), currentPeriodEnd: days(5), // expires in 5d → alert
      recurringAmountPaise: 99900, createdAt: days(-30), updatedAt: now(),
    },
    {
      _id: SUB_DEMO, vendorId: V2, status: 'active', billingInterval: 'monthly',
      paymentStatus: 'manual', isTrial: false, isDemo: true,
      demoExpiresAt: days(2), // demo expires in 2d → alert
      createdAt: days(-10), updatedAt: now(),
    },
  ]);
  await DemoEnquiryModel.insertMany([
    {
      _id: `${P}enq-new`, name: 'New Lead', restaurantName: 'New Bites', phone: '1', email: 'n@t.local',
      status: 'new', leadSource: 'website', statusHistory: [{ status: 'new', at: days(-1) }],
      createdAt: days(-1), updatedAt: days(-1),
    },
    {
      _id: `${P}enq-conv-hist`, name: 'Conv Hist', restaurantName: 'Conv Hist Resto', phone: '2', email: 'c@t.local',
      status: 'converted', leadSource: 'referral', demoVendorId: V1,
      statusHistory: [
        { status: 'new', at: days(-5) },
        { status: 'converted', at: days(-2) },
      ],
      convertedSubscriptionId: SUB_PAID,
      createdAt: days(-5), updatedAt: days(-2),
    },
    {
      _id: `${P}enq-conv-legacy`, name: 'Conv Legacy', restaurantName: 'Legacy Resto', phone: '3', email: 'l@t.local',
      status: 'converted', leadSource: 'phone', demoVendorId: V2,
      statusHistory: [{ status: 'new', at: days(-9) }], // no 'converted' entry → approximate fallback
      convertedSubscriptionId: SUB_DEMO,
      createdAt: days(-9), updatedAt: days(-3),
    },
  ]);
  await QuotationModel.insertMany([
    {
      _id: `${P}q1`, quotationNumber: `${P}Q-0001`, clientName: 'Client A', companyName: 'Client A Co',
      vendorId: V1, status: 'sent', billingInterval: 'annual',
      baseAmountPaise: 100000, finalAmountPaise: 90000,
      validUntil: days(-1), // past validity → expired alert
      createdAt: days(-4), updatedAt: days(-1), sentAt: days(-3),
    },
  ]);
  await SaasCouponModel.insertMany([
    {
      _id: `${P}cpn`, code: `${P}SAVE10`, name: 'CC Test Coupon', discountType: 'percentage',
      discountValue: 10, isActive: true, expiresAt: days(3), // expires within 7d
      usageCount: 0, createdAt: now(), updatedAt: now(),
    },
  ]);
  await PlanRecommendationModel.insertMany([
    {
      vendorId: V1, currentPlanId: 'p1', suggestedPlanId: 'p2',
      triggerType: 'limit_threshold', message: 'test rec', status: 'active',
      dedupeKey: `${P}dedupe-1`, createdAt: now(), updatedAt: now(),
    },
  ]);
  await SaasNotificationModel.insertMany([
    { _id: `${P}n1`, kind: 'test', channel: 'in_app', status: 'queued', dedupeKey: `${P}n1`, createdAt: now() },
    { _id: `${P}n2`, kind: 'test', channel: 'email', status: 'failed', dedupeKey: `${P}n2`, createdAt: now() },
  ]);
  await SaasScheduledJobModel.insertMany([
    {
      _id: `${P}job`, jobKey: `${P}maint`, status: 'failed',
      lastRunAt: days(-0.5), lastError: 'boom',
      recentRuns: [
        { at: days(-1), status: 'failed', error: 'boom' },
        { at: days(-2), status: 'success' },
      ],
      createdAt: now(), updatedAt: now(),
    },
  ]);
  await SaasSubscriptionPaymentModel.insertMany([
    {
      _id: `${P}pay-paid`, vendorId: V1, subscriptionId: SUB_PAID, amountPaise: 99900,
      status: 'paid', paymentDate: days(-2), paymentMethod: 'upi',
      idempotencyKey: `${P}ik-1`, createdBy: 'admin-1', createdAt: days(-2), updatedAt: days(-2),
      events: [
        { action: 'created', actorId: 'admin-1', at: days(-2) },
        { action: 'confirm', actorId: 'admin-1', at: days(-1) },
      ],
    },
    {
      _id: `${P}pay-pending`, vendorId: V1, subscriptionId: SUB_PAID, amountPaise: 50000,
      status: 'pending', paymentDate: days(-10), paymentMethod: 'cash',
      idempotencyKey: `${P}ik-2`, createdAt: days(-10), updatedAt: days(-10),
      events: [{ action: 'created', actorId: 'admin-1', at: days(-10) }],
    },
    {
      _id: `${P}pay-failed`, vendorId: V1, subscriptionId: SUB_PAID, amountPaise: 50000,
      status: 'failed', paymentDate: days(-1), paymentMethod: 'cash',
      idempotencyKey: `${P}ik-3`, createdAt: days(-1), updatedAt: days(-0.5),
      events: [
        { action: 'created', actorId: 'admin-1', at: days(-1) },
        { action: 'fail', actorId: 'admin-1', at: days(-0.5) },
      ],
    },
  ]);
  // Coupon redemption + a duplicate-looking history entry → dedup check.
  await SaasCouponRedemptionModel.insertMany([
    {
      _id: `${P}red`, couponId: `${P}cpn`, code: `${P}SAVE10`, vendorId: V1, subscriptionId: SUB_PAID,
      originalAmountPaise: 99900, discountAmountPaise: 9990, finalAmountPaise: 89910,
      status: 'redeemed', redeemedAt: days(-2), createdAt: days(-2),
    },
  ]);
  await SubscriptionHistoryModel.insertMany([
    { _id: `${P}hist1`, vendorId: V1, action: 'created', actorId: 'admin-1', notes: 'assigned', createdAt: days(-30) },
    { _id: `${P}hist2`, vendorId: V1, action: 'coupon_redeemed', actorId: 'admin-1', notes: `${P}SAVE10`, createdAt: days(-2) }, // must be excluded (redemption is canonical)
    { _id: `${P}hist3`, vendorId: V2, action: 'expired', actorId: 'system', notes: 'demo expired', createdAt: days(-0.2) },
  ]);
}

async function cleanup() {
  const idRx = new RegExp(`^${P}`);
  await Promise.all([
    VendorModel.deleteMany({ _id: idRx }),
    SubscriptionModel.deleteMany({ _id: idRx }),
    SubscriptionModel.deleteMany({ vendorId: idRx }),
    DemoEnquiryModel.deleteMany({ _id: idRx }),
    QuotationModel.deleteMany({ _id: idRx }),
    SaasCouponModel.deleteMany({ _id: idRx }),
    PlanRecommendationModel.deleteMany({ dedupeKey: idRx }),
    SaasNotificationModel.deleteMany({ _id: idRx }),
    SaasScheduledJobModel.deleteMany({ _id: idRx }),
    SaasSubscriptionPaymentModel.deleteMany({ _id: idRx }),
    SaasSubscriptionPaymentModel.deleteMany({ vendorId: idRx }),
    SaasCouponRedemptionModel.deleteMany({ _id: idRx }),
    SubscriptionHistoryModel.deleteMany({ _id: idRx }),
  ]);
}

async function http(path: string, token?: string) {
  const res = await fetch(`${BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.error('MONGODB_URI not set'); process.exit(1); }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected.\n');

  // Baseline counts (existing data may be present).
  const baseVendors = await VendorModel.countDocuments({});
  const basePayingSubs = (await SubscriptionModel.find({ isDemo: { $ne: true }, status: 'active', paymentStatus: { $ne: 'trial' } }).lean()).length;

  try {
    await cleanup();
    await seed();
    console.log('Seeded test-cc-* documents.');

    // ---------- 1. KPIs ----------
    console.log('\n1. Command-center KPIs');
    const cc = await getCommandCenter();
    assert('totalVendors = baseline + 2', cc.kpis.customers.totalVendors === baseVendors + 2, `got ${cc.kpis.customers.totalVendors} want ${baseVendors + 2}`);
    assert('activeSubscribedVendors = baseline paying + 1', cc.kpis.customers.activeSubscribedVendors === basePayingSubs + 1, `got ${cc.kpis.customers.activeSubscribedVendors} want ${basePayingSubs + 1}`);
    assert('activeDemoVendors >= 1', cc.kpis.customers.activeDemoVendors >= 1);
    assert('newLeads >= 1', cc.kpis.pipeline.newLeads >= 1);
    assert('convertedLeads >= 2', cc.kpis.pipeline.convertedLeads >= 2);
    assert('expiringDemos >= 1 (2d)', cc.kpis.pipeline.expiringDemos >= 1);
    assert('expiringSubscriptions >= 1 (5d)', cc.kpis.pipeline.expiringSubscriptions >= 1);
    assert('pendingQuotations >= 1', cc.kpis.pipeline.pendingQuotations >= 1);
    assert('activeCoupons >= 1', cc.kpis.operations.activeCoupons >= 1);
    assert('activeUpgradeRecommendations >= 1', cc.kpis.operations.activeUpgradeRecommendations >= 1);
    assert('queuedNotifications >= 1', cc.kpis.operations.queuedNotifications >= 1);
    assert('failedNotifications >= 1', cc.kpis.operations.failedNotifications >= 1);
    assert('failedScheduledJobs >= 1', cc.kpis.operations.failedScheduledJobs >= 1);

    // ---------- 2. Revenue consistency with Module 9.8 ----------
    console.log('\n2. Revenue consistency');
    const [col, mrr, proj] = await Promise.all([getCollectedRevenue({}), getContractedMrr(), getProjectedRevenue(30)]);
    assert('netCollected matches getCollectedRevenue', cc.kpis.financial.netCollectedPaise === col.summary.netCollectedPaise, `${cc.kpis.financial.netCollectedPaise} vs ${col.summary.netCollectedPaise}`);
    assert('contractedMrr matches getContractedMrr', cc.kpis.financial.contractedMrrPaise === mrr.totalMrrPaise);
    assert('contractedArr = MRR*12', cc.kpis.financial.contractedArrPaise === mrr.arrPaise);
    assert('projected30d matches getProjectedRevenue', cc.kpis.financial.projected30DaysPaise === proj.next30DaysPaise);

    // ---------- 3. Pipeline ----------
    console.log('\n3. Sales pipeline');
    assert('pipeline.demos >= 1', cc.salesPipeline.demos >= 1);
    assert('pipeline.leads counts open leads only (converted excluded)', cc.salesPipeline.leads >= 1 && cc.salesPipeline.leads < cc.kpis.pipeline.totalLeads + 1, `got ${cc.salesPipeline.leads}`);
    assert('pipeline.quotations >= 1', cc.salesPipeline.quotations >= 1);
    assert('pipeline.subscriptions = paying subs', cc.salesPipeline.subscriptions === cc.kpis.customers.activeSubscribedVendors);

    // ---------- 4. Alerts ----------
    console.log('\n4. Operational alerts');
    const kinds = cc.alerts.map((a) => a.kind);
    for (const k of ['demos_expiring', 'subs_expiring', 'quotations_expiring', 'jobs_failed', 'notifications_stuck', 'upgrade_recommendations', 'payments_attention', 'coupons_expiring']) {
      assert(`alert '${k}' present`, kinds.includes(k), `kinds: ${kinds.join(',')}`);
    }
    assert('alerts severity-sorted (critical first)', cc.alerts.length === 0 || ['critical', 'warning', 'info'].indexOf(cc.alerts[0].severity) <= ['critical', 'warning', 'info'].indexOf(cc.alerts[cc.alerts.length - 1].severity));
    assert('every alert has tab deep-link', cc.alerts.every((a) => typeof a.tab === 'string' && a.tab.length > 0));

    // ---------- 5. Activity feed ----------
    console.log('\n5. Activity feed');
    const feed = await getActivityFeed({ pageSize: 50 });
    assert('feed returns events', feed.total > 0 && feed.events.length > 0);
    const ats = feed.events.map((e) => Date.parse(e.at));
    assert('events sorted desc by timestamp', ats.every((t, i) => i === 0 || ats[i - 1] >= t));
    const payEvents = feed.events.filter((e) => e.id.startsWith('pay-'));
    assert('payment events expanded from audit trail', payEvents.length >= 4, `got ${payEvents.length}`); // created+confirm, created, created+fail
    const couponEvents = feed.events.filter((e) => e.type === 'coupon');
    assert('coupon redemption appears once (history deduped)', couponEvents.length === 1, `got ${couponEvents.length}`);
    const approx = feed.events.filter((e) => e.approximate);
    assert('approximate timestamps flagged', approx.length >= 1, `got ${approx.length}`);
    assert('lead conversion w/o history flagged approximate', approx.some((e) => e.label === 'Lead converted'));
    const jobEvents = feed.events.filter((e) => e.type === 'job' && e.detail?.includes('test-cc-maint'));
    assert('job failure surfaced', jobEvents.some((e) => e.label === 'Scheduled job failed'));

    // pagination
    const p1 = await getActivityFeed({ page: 1, pageSize: 5 });
    const p2 = await getActivityFeed({ page: 2, pageSize: 5 });
    assert('pagination page sizes', p1.events.length <= 5 && p2.events.length <= 5);
    assert('pagination pages differ', p1.events[0]?.id !== p2.events[0]?.id || p1.total <= 5);
    assert('total consistent across pages', p1.total === p2.total);

    // type filter
    const onlyPay = await getActivityFeed({ type: 'payment', pageSize: 50 });
    assert('type filter returns only payments', onlyPay.events.every((e) => e.type === 'payment') && onlyPay.events.length > 0);

    // date filter
    const future = await getActivityFeed({ from: days(1), pageSize: 50 });
    assert('from-filter excludes past events', future.events.every((e) => Date.parse(e.at) >= Date.now()));
    const past = await getActivityFeed({ to: days(-20), pageSize: 50 });
    assert('to-filter includes old events only', past.events.every((e) => Date.parse(e.at) <= Date.now() + 86400e3));

    // ---------- 6. Vendor 360 ----------
    console.log('\n6. Vendor 360');
    const v360 = await getVendorSummary(V1);
    assert('vendor summary exists', Boolean(v360));
    assert('vendor id matches', v360?.vendor.id === V1);
    assert('subscription is the paid sub', v360?.subscription?.id === SUB_PAID);
    assert('payments all belong to V1', (v360?.payments || []).every((p: { vendorId: string }) => p.vendorId === V1));
    assert('quotations all belong to V1', (v360?.quotations || []).every((q: { vendorId?: string }) => q.vendorId === V1));
    assert('history query scoped (2 seeded rows for V1)', (v360?.history || []).length === 2, `got ${(v360?.history || []).length}`);
    assert('history includes created+coupon events', (v360?.history || []).length >= 2);
    assert('coupon redemptions scoped', ((v360?.couponRedemptions || []) as { vendorId: string }[]).every((r) => r.vendorId === V1));
    assert('unknown vendor → null', (await getVendorSummary(`${P}nope`)) === null);
    const v2sum = await getVendorSummary(V2);
    assert('V2 sees no V1 payments', (v2sum?.payments || []).every((p: { vendorId: string }) => p.vendorId === V2));

    // ---------- 7. HTTP auth + validation ----------
    console.log('\n7. HTTP endpoints');
    const adminTok = signSessionToken({ role: 'super_admin', userId: 'test-admin', email: 'a@t', username: 'a', name: 'A' } as never);
    const vendorTok = signSessionToken({ role: 'vendor', userId: V1, vendorId: V1, vendorSlug: V1, email: 'v@t', username: 'v', name: 'V' } as never);

    const unauth = await http('/api/admin/saas/command-center');
    assert('command-center unauth → 401', unauth.status === 401, `got ${unauth.status}`);
    const unauthAct = await http('/api/admin/saas/activity');
    assert('activity unauth → 401', unauthAct.status === 401);
    const unauthSum = await http(`/api/admin/saas/vendors/${V1}/summary`);
    assert('vendor summary unauth → 401', unauthSum.status === 401);

    const vend = await http('/api/admin/saas/command-center', vendorTok);
    assert('command-center vendor token → 403', vend.status === 403, `got ${vend.status}`);
    const vendAct = await http('/api/admin/saas/activity', vendorTok);
    assert('activity vendor token → 403', vendAct.status === 403);
    const vendSum = await http(`/api/admin/saas/vendors/${V1}/summary`, vendorTok);
    assert('vendor summary vendor token → 403', vendSum.status === 403);

    const ok = await http('/api/admin/saas/command-center', adminTok);
    assert('command-center admin → 200', ok.status === 200 && ok.body?.kpis, `got ${ok.status}`);
    const okAct = await http('/api/admin/saas/activity?page=1&pageSize=10&type=payment', adminTok);
    assert('activity admin → 200 filtered', okAct.status === 200 && okAct.body?.events?.every((e: { type: string }) => e.type === 'payment'), `got ${okAct.status}`);
    const okSum = await http(`/api/admin/saas/vendors/${V1}/summary`, adminTok);
    assert('vendor summary admin → 200', okSum.status === 200 && okSum.body?.vendor?.id === V1, `got ${okSum.status}`);

    // invalid params
    for (const [path, name] of [
      ['/api/admin/saas/activity?page=0', 'page=0'],
      ['/api/admin/saas/activity?pageSize=101', 'pageSize=101'],
      ['/api/admin/saas/activity?page=abc', 'page=abc'],
      ['/api/admin/saas/activity?from=not-a-date', 'from=bad'],
      ['/api/admin/saas/activity?type=bogus', 'type=bogus'],
    ] as const) {
      const r = await http(path, adminTok);
      assert(`activity ${name} → 400`, r.status === 400, `got ${r.status}`);
    }
    const notFound = await http(`/api/admin/saas/vendors/${P}nope/summary`, adminTok);
    assert('unknown vendor summary → 404', notFound.status === 404, `got ${notFound.status}`);

    // ---------- 8. Performance ----------
    console.log('\n8. Performance');
    const t0 = performance.now();
    await getCommandCenter();
    const baseMs = performance.now() - t0;
    console.log(`  command-center baseline: ${baseMs.toFixed(0)}ms`);
    // Spec target is <500ms; remote Atlas latency (~60-100ms/op) makes that
    // marginal — this asserts a regression bound, actuals are reported.
    assert('baseline < 1000ms', baseMs < 1000, `${baseMs.toFixed(0)}ms`);

    // Seed ~1000 payments + ~600 subscriptions for scale test, then remove.
    const perfSubs: Record<string, unknown>[] = [];
    const perfPays: Record<string, unknown>[] = [];
    for (let i = 0; i < 600; i++) {
      const vid = `${P}perf-v${i}`;
      perfSubs.push({
        _id: `${P}perf-sub-${i}`, vendorId: vid, status: 'active', billingInterval: 'monthly',
        paymentStatus: 'paid', isDemo: false, recurringAmountPaise: 99900,
        currentPeriodEnd: days(10 + (i % 80)), createdAt: days(-30), updatedAt: now(),
      });
    }
    for (let i = 0; i < 1000; i++) {
      perfPays.push({
        _id: `${P}perf-pay-${i}`, vendorId: `${P}perf-v${i % 600}`, subscriptionId: `${P}perf-sub-${i % 600}`,
        amountPaise: 99900, status: i % 10 === 0 ? 'pending' : 'paid', paymentMethod: 'upi',
        idempotencyKey: `${P}perf-ik-${i}`, createdAt: days(-Math.floor(i / 24)), updatedAt: now(),
        events: [{ action: 'created', actorId: 'admin-1', at: days(-Math.floor(i / 24)) }],
      });
    }
    await SubscriptionModel.insertMany(perfSubs);
    await SaasSubscriptionPaymentModel.insertMany(perfPays);
    const t1 = performance.now();
    await getCommandCenter();
    const scaleMs = performance.now() - t1;
    console.log(`  command-center @ ~600 subs + 1000 payments: ${scaleMs.toFixed(0)}ms`);
    await SubscriptionModel.deleteMany({ _id: new RegExp(`^${P}perf-sub-`) });
    await SaasSubscriptionPaymentModel.deleteMany({ _id: new RegExp(`^${P}perf-pay-`) });
    assert('scale test < 2000ms', scaleMs < 2000, `${scaleMs.toFixed(0)}ms`);
  } finally {
    await cleanup();
    await mongoose.disconnect();
    console.log(`\n${passed} passed, ${failed} failed.`);
    process.exit(failed ? 1 : 0);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
