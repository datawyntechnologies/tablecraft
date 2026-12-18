/**
 * SaaS access-control regression tests.
 *
 * Runs against the configured MONGODB_URI. Creates only temporary test
 * documents (vendor id prefix `test-saas-`) and removes them afterwards.
 * Does NOT modify existing vendors, plans, features, or settings.
 *
 * Usage: npx tsx scripts/test-saas-access.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import {
  checkPersistentRateLimit,
  checkPlanLimit,
  invalidateEntitlementsCache,
  isPlatformAdmin,
  listPlatformAdmins,
  resolveEffectiveEntitlements,
} from '../server/saas.js';
import {
  SubscriptionModel,
  SubscriptionPlanModel,
  RateLimitModel,
} from '../server/models.js';
import type { Vendor } from '../src/shared/types.js';

let passed = 0;
let failed = 0;
function assert(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${detail}`); }
}

const TEST_VENDOR = 'test-saas-vendor-1';
const TEST_VENDOR_NEW = 'test-saas-vendor-new';
const TEST_VENDOR_PLAN = 'test-saas-vendor-plan';
const TEST_VENDOR_2 = 'test-saas-vendor-2';

function fakeVendor(id: string, requiresSubscription?: boolean): Vendor {
  return {
    id,
    slug: id,
    status: 'active',
    loginEmail: `${id}@test.local`,
    loginUsername: id,
    requiresSubscription,
    entitlements: {
      whatsappAlerts: true,
      emailAlerts: true,
      sidebarModules: {
        overview: true, live_orders: true, pos_billing: true, menu: true,
        qr_tables: true, crm: true, campaigns: true, offers: true,
        reviews: true, analytics: true, users: true, settings: true,
      },
    },
    settings: { restaurantName: id } as Vendor['settings'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.error('MONGODB_URI not set'); process.exit(1); }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected to MongoDB.\n');

  const starter = await SubscriptionPlanModel.findOne({ code: 'starter' }).lean() as { _id: string } | null;
  assert('default starter plan exists (seeded)', Boolean(starter));

  try {
    // ---------- 1. Grandfathered vs subscription-required vendors ----------
    console.log('1. Grandfathered access mechanism');
    const legacy = await resolveEffectiveEntitlements(fakeVendor(TEST_VENDOR));
    assert('legacy vendor (no flag, no sub) → grandfathered', legacy.mode === 'grandfathered', `got ${legacy.mode}`);
    assert('legacy vendor keeps all modules', Object.values(legacy.sidebarModules).every(Boolean));

    const managed = await resolveEffectiveEntitlements(fakeVendor(TEST_VENDOR_NEW, true));
    assert('new vendor (requiresSubscription, no sub) → restricted', managed.mode === 'restricted' && managed.status === 'none', `got ${managed.mode}/${managed.status}`);
    assert('restricted vendor cannot use pos/menu/orders', managed.sidebarModules.pos_billing === false && managed.sidebarModules.menu === false);
    assert('restricted vendor keeps overview+settings', managed.sidebarModules.overview === true && managed.sidebarModules.settings === true);

    // ---------- 2. Plan assignment & feature restrictions ----------
    console.log('\n2. Plan assignment & restrictions');
    if (starter) {
      await SubscriptionModel.deleteMany({ vendorId: TEST_VENDOR_PLAN });
      await SubscriptionModel.create({
        _id: 'test-saas-sub-1', vendorId: TEST_VENDOR_PLAN, planId: starter._id,
        status: 'active', billingInterval: 'monthly', paymentStatus: 'manual',
        currentPeriodStart: new Date().toISOString(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400e3).toISOString(),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      });
      invalidateEntitlementsCache(TEST_VENDOR_PLAN);
      const eff = await resolveEffectiveEntitlements(fakeVendor(TEST_VENDOR_PLAN, true));
      assert('assigned vendor → plan mode', eff.mode === 'plan', `got ${eff.mode}`);
      assert('starter disables pos_billing', eff.sidebarModules.pos_billing === false);
      assert('starter keeps menu module', eff.sidebarModules.menu === true);
      assert('starter whatsapp alerts off', eff.alertChannels.whatsapp === false);
      const lim = await checkPlanLimit(fakeVendor(TEST_VENDOR_PLAN, true), 'tables', 1);
      assert('starter table limit = 10', lim.limit === 10, `got ${lim.limit}`);
      assert('table usage counted per-vendor (0 used)', lim.used === 0 && lim.allowed === true);
      const staffLim = await checkPlanLimit(fakeVendor(TEST_VENDOR_PLAN, true), 'staff_users', 1);
      assert('starter staff limit = 1', staffLim.limit === 1, `got ${staffLim.limit}`);
    }

    // ---------- 3. Expired subscription ----------
    console.log('\n3. Subscription expiry');
    await SubscriptionModel.deleteMany({ vendorId: TEST_VENDOR_2 });
    await SubscriptionModel.create({
      _id: 'test-saas-sub-2', vendorId: TEST_VENDOR_2, planId: starter?._id,
      status: 'active', billingInterval: 'monthly', paymentStatus: 'manual',
      currentPeriodStart: new Date(Date.now() - 60 * 86400e3).toISOString(),
      currentPeriodEnd: new Date(Date.now() - 86400e3).toISOString(), // ended yesterday
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    invalidateEntitlementsCache(TEST_VENDOR_2);
    const expired = await resolveEffectiveEntitlements(fakeVendor(TEST_VENDOR_2, true));
    assert('elapsed subscription → restricted/expired', expired.mode === 'restricted' && expired.status === 'expired', `got ${expired.mode}/${expired.status}`);
    assert('expired vendor loses plan modules', expired.sidebarModules.menu === false && expired.sidebarModules.pos_billing === false);

    // ---------- 4. Tenant isolation (usage counts are vendor-scoped) ----------
    console.log('\n4. Tenant isolation');
    const limA = await checkPlanLimit(fakeVendor(TEST_VENDOR_PLAN, true), 'tables', 1);
    const limB = await checkPlanLimit(fakeVendor(TEST_VENDOR_2, true), 'tables', 1);
    assert('plan vendor limited to 10 tables', limA.limit === 10, `got ${limA.limit}`);
    assert('expired vendor has zero table limit', limB.limit === 0 && limB.allowed === false, `got limit=${limB.limit} allowed=${limB.allowed}`);

    // ---------- 5. Persistent rate limiting ----------
    console.log('\n5. Persistent rate limiting');
    const bucketKey = 'test-saas-rl';
    await RateLimitModel.deleteMany({ _id: new RegExp(`^demo-enquiry:${bucketKey}`) });
    const r1 = await checkPersistentRateLimit('demo-enquiry', bucketKey, 2, 60_000);
    const r2 = await checkPersistentRateLimit('demo-enquiry', bucketKey, 2, 60_000);
    const r3 = await checkPersistentRateLimit('demo-enquiry', bucketKey, 2, 60_000);
    assert('first two requests allowed', r1 === true && r2 === true);
    assert('third request rejected (persistent)', r3 === false);
    // Simulate a second instance: same DB doc must be consulted.
    const stored = await RateLimitModel.findOne({ _id: `demo-enquiry:${bucketKey}` }).lean();
    assert('hits persisted in MongoDB', ((stored as { hits?: unknown[] } | null)?.hits?.length || 0) === 3);

    // ---------- 6. Admin directory & validation ----------
    console.log('\n6. Admin directory');
    const admins = await listPlatformAdmins();
    assert('admin directory lists super admins', admins.length >= 1 && admins.every((a) => a.id && a.name !== undefined), `got ${admins.length}`);
    assert('real admin id validates', await isPlatformAdmin(admins[0]?.id || ''));
    assert('bogus admin id rejected', !(await isPlatformAdmin('not-a-real-admin-id')));
  } finally {
    // Cleanup only test documents.
    await SubscriptionModel.deleteMany({ vendorId: { $in: [TEST_VENDOR, TEST_VENDOR_NEW, TEST_VENDOR_PLAN, TEST_VENDOR_2] } });
    await SubscriptionModel.deleteMany({ _id: { $in: ['test-saas-sub-1', 'test-saas-sub-2'] } });
    await RateLimitModel.deleteMany({ _id: new RegExp(`^demo-enquiry:test-saas-rl`) });
    await mongoose.disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
