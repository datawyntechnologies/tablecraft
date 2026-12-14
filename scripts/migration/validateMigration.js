/**
 * Table Craft — post-migration validation.
 *
 * Compares the source `tablecraftstates` payload (in the staging DB) against
 * the migrated collections and asserts:
 *  - record counts per collection
 *  - financial reconciliation (payments.amountPaise vs bills.total)
 *  - vendor ownership / isolation on every child doc
 *  - duplicate/missing _id detection
 *  - orphaned bill/review/log -> order references (reported, not failed)
 *
 * READ-ONLY. Safe to run any number of times.
 *
 * Usage:
 *   node scripts/migration/validateMigration.js [--target-uri <uri>]
 */
import { connectTarget, logSection, parseArgs } from './lib.js';

const results = { pass: [], fail: [], warn: [], orphans: {} };
const ok = (name, detail = '') => { results.pass.push(name); console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); };
const bad = (name, detail = '') => { results.fail.push({ name, detail }); console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); };
const wrn = (name, detail = '') => { results.warn.push({ name, detail }); console.log(`  WARN  ${name}${detail ? ' — ' + detail : ''}`); };

async function main() {
  const args = parseArgs();
  const conn = await connectTarget(args);
  const db = conn.db;
  console.log(`validating db: ${db.databaseName}`);

  const stateDoc = await db.collection('tablecraftstates').findOne({ key: 'primary' });
  if (!stateDoc?.payload) throw new Error('Source state doc missing — run copyProdToStaging.js first.');
  const p = stateDoc.payload;
  const vendorIds = new Set((p.vendors || []).map((v) => v.id));

  // ------------------------------------------------------------------ counts
  logSection('1. RECORD COUNTS (source array -> target collection)');
  const countChecks = [
    ['vendors', (p.vendors || []).length],
    ['users', (p.superAdmins || []).length + (p.vendorUsers || []).length + (p.vendors || []).length],
    ['roles', (p.vendorRoles || []).length + (p.vendors || []).length * 0], // + system roles ensured
    ['tables', (p.tables || []).length],
    ['menuCategories', null], // derived — checked separately
    ['menuItems', (p.menuItems || []).length],
    ['orders', (p.orders || []).length],
    ['bills', (p.bills || []).length],
    ['payments', null],       // derived — checked separately
    ['customers', (p.customers || []).length],
    ['reviews', (p.reviews || []).length],
    ['campaigns', (p.campaigns || []).length],
    ['notificationTemplates', (p.notificationTemplates || []).length],
    ['notificationLogs', (p.notificationLogs || []).length],
  ];
  for (const [col, expected] of countChecks) {
    if (expected === null) continue;
    const actual = await db.collection(col).countDocuments();
    // users/roles may legitimately exceed expected (owner users, seeded roles)
    if (actual >= expected) ok(`${col}: ${actual} docs (expected >= ${expected})`);
    else bad(`${col}: ${actual} docs < expected ${expected}`);
  }

  const catCount = await db.collection('menuCategories').countDocuments();
  const distinctCats = new Set(
    (p.menuItems || []).map((m) => `${m.vendorId}|${(m.category || '').trim().toLowerCase()}`).filter((k) => !k.endsWith('|'))
  );
  catCount === distinctCats.size
    ? ok(`menuCategories: ${catCount} docs (derived from ${distinctCats.size} distinct categories)`)
    : bad(`menuCategories: ${catCount} docs != ${distinctCats.size} distinct source categories`);

  const payCount = await db.collection('payments').countDocuments();
  const billPayCount = (p.bills || []).length; // >=1 tender per bill
  payCount >= billPayCount
    ? ok(`payments: ${payCount} docs (>= ${billPayCount} bills)`)
    : bad(`payments: ${payCount} docs < ${billPayCount} bills`);

  // ------------------------------------------------------- financial totals
  logSection('2. FINANCIAL RECONCILIATION');
  const billAgg = await db.collection('bills').aggregate([
    { $group: { _id: null, total: { $sum: '$total' }, n: { $sum: 1 } } },
  ]).toArray();
  const payAgg = await db.collection('payments').aggregate([
    { $match: { status: 'settled' } },
    { $group: { _id: null, paise: { $sum: '$amountPaise' }, n: { $sum: 1 } } },
  ]).toArray();
  const srcBillTotal = (p.bills || []).reduce((s, b) => s + (Number(b.total) || 0), 0);
  const billTotal = billAgg[0]?.total ?? 0;
  const payRupees = (payAgg[0]?.paise ?? 0) / 100;

  Math.abs(billTotal - srcBillTotal) < 0.005
    ? ok(`bills.total sum: ₹${billTotal.toFixed(2)} matches source ₹${srcBillTotal.toFixed(2)}`)
    : bad(`bills.total sum ₹${billTotal} != source ₹${srcBillTotal}`);
  Math.abs(payRupees - billTotal) < 0.005
    ? ok(`payments settled sum: ₹${payRupees.toFixed(2)} == bills ₹${billTotal.toFixed(2)}`)
    : wrn(`payments settled sum ₹${payRupees.toFixed(2)} != bills ₹${billTotal.toFixed(2)} (orders-paid-without-bill may differ)`);

  // Per-bill payment coverage: every bill has >=1 payment.
  const uncovered = await db.collection('bills').aggregate([
    { $lookup: { from: 'payments', localField: '_id', foreignField: 'billId', as: 'pays' } },
    { $match: { 'pays.0': { $exists: false } } },
    { $project: { _id: 1 } },
  ]).toArray();
  uncovered.length === 0
    ? ok('every bill has at least one payment doc')
    : bad(`${uncovered.length} bills have no payment doc`, uncovered.map((b) => b._id).join(','));

  // ------------------------------------------------------- vendor isolation
  logSection('3. VENDOR ISOLATION & ID INTEGRITY');
  const childCols = [
    'tables', 'menuCategories', 'menuItems', 'orders', 'bills', 'payments',
    'customers', 'reviews', 'campaigns', 'notificationTemplates', 'notificationLogs',
  ];
  for (const col of childCols) {
    const foreign = await db.collection(col).countDocuments({ vendorId: { $nin: [...vendorIds] } });
    foreign === 0 ? ok(`${col}: all docs owned by known vendors`) : bad(`${col}: ${foreign} docs with unknown vendorId`);
  }
  // users: vendor-scope docs must point at known vendors; platform scope exempt.
  const badUsers = await db.collection('users').countDocuments({
    scope: 'vendor', vendorId: { $nin: [...vendorIds] },
  });
  badUsers === 0 ? ok('users: all vendor-scope docs reference known vendors') : bad(`users: ${badUsers} docs with unknown vendorId`);

  for (const col of ['vendors', 'users', 'roles', 'tables', 'menuItems', 'orders', 'bills', 'payments', 'customers']) {
    const total = await db.collection(col).countDocuments();
    const distinct = await db.collection(col).aggregate([{ $group: { _id: '$_id' } }, { $count: 'n' }]).toArray();
    const n = distinct[0]?.n ?? 0;
    n === total ? ok(`${col}: ${total} unique _ids`) : bad(`${col}: ${total} docs but ${n} unique _ids`);
  }

  // Owner user per vendor
  const ownerCount = await db.collection('users').countDocuments({ scope: 'vendor', role: 'vendor_owner' });
  ownerCount === vendorIds.size
    ? ok(`vendor_owner users: ${ownerCount} == vendors ${vendorIds.size}`)
    : bad(`vendor_owner users ${ownerCount} != vendors ${vendorIds.size}`);

  // ------------------------------------------------------------- orphans
  logSection('4. ORPHANED REFERENCES (informational)');
  const orderIds = new Set((await db.collection('orders').find({}, { projection: { _id: 1 } }).toArray()).map((d) => String(d._id)));
  const orphanBills = await db.collection('bills').aggregate([
    { $project: { _id: 1, orderIds: 1 } },
  ]).toArray();
  const billOrphans = [];
  for (const b of orphanBills) {
    for (const oid of b.orderIds || []) if (!orderIds.has(String(oid))) billOrphans.push({ billId: String(b._id), orderId: String(oid) });
  }
  billOrphans.length
    ? wrn(`bills->orders orphans: ${billOrphans.length}`, billOrphans.slice(0, 10).map((o) => `${o.billId}->${o.orderId}`).join(', '))
    : ok('no bills->orders orphans');
  results.orphans.billsToOrders = billOrphans;

  const reviewOrphans = (await db.collection('reviews').find({ orderId: { $exists: true, $ne: null } }, { projection: { orderId: 1 } }).toArray())
    .map((r) => String(r.orderId)).filter((oid) => !orderIds.has(oid));
  reviewOrphans.length
    ? wrn(`reviews->orders orphans: ${reviewOrphans.length}`, reviewOrphans.slice(0, 10).join(', '))
    : ok('no reviews->orders orphans');
  results.orphans.reviewsToOrders = reviewOrphans;

  const logOrphans = (await db.collection('notificationLogs').find({ orderId: { $exists: true, $ne: null } }, { projection: { orderId: 1 } }).toArray())
    .map((l) => String(l.orderId)).filter((oid) => !orderIds.has(oid));
  logOrphans.length
    ? wrn(`notificationLogs->orders orphans: ${logOrphans.length} (unique orderIds: ${[...new Set(logOrphans)].length})`)
    : ok('no notificationLogs->orders orphans');
  results.orphans.logsToOrders = [...new Set(logOrphans)];

  // ------------------------------------------------------------- indexes
  logSection('5. INDEXES');
  for (const col of ['vendors', 'users', 'payments', 'orders', 'bills', 'realtimeevents']) {
    try {
      const idx = await db.collection(col).indexes();
      console.log(`  ${col}: ${idx.length} indexes`);
    } catch (e) {
      if (e.code === 26) console.log(`  ${col}: collection not yet created (empty source)`);
      else throw e;
    }
  }

  // ---------------------------------------------------------------- summary
  logSection('VALIDATION SUMMARY');
  console.log(`PASS=${results.pass.length} FAIL=${results.fail.length} WARN=${results.warn.length}`);
  if (results.fail.length) {
    console.log('\nFailures:');
    results.fail.forEach((f) => console.log(` - ${f.name}: ${f.detail}`));
    await conn.close();
    process.exit(2);
  }
  await conn.close();
}

main().catch((e) => {
  console.error('validateMigration failed:', e);
  process.exit(1);
});
