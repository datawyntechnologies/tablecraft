/**
 * Temporary audit test for Customer Order Continuity concurrency fixes.
 * Uses clearly-marked fixture ids and deletes everything it creates.
 * Run: npx tsx scripts/tmp-session-audit-test.ts
 */
import mongoose from 'mongoose';
import { initStore, attachOrderToTableSession } from '../server/store.js';
import { TableModel, CustomerSessionModel, OrderModel } from '../server/models.js';
import {
  generateCustomerSessionToken,
  hashCustomerSessionToken,
} from '../server/customer-sessions.js';

const VENDOR = '__audit_concurrency_vendor__';
const TABLE = '__audit_concurrency_table__';

let failures = 0;
function check(name: string, cond: boolean, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
}

async function main() {
  await initStore();
  if (mongoose.connection.readyState !== 1) {
    console.error('Mongo not connected — aborting');
    process.exit(1);
  }

  // ---- Fixture: vacant table for a fake vendor ----
  await TableModel.deleteOne({ _id: TABLE });
  await TableModel.insertOne({
    _id: TABLE,
    vendorId: VENDOR,
    number: 'AUDIT-1',
    status: 'vacant',
    activeOrderIds: [],
  });

  // ---- Test 1: 8 concurrent dine-in attaches on a vacant table ----
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      attachOrderToTableSession(VENDOR, TABLE, `audit-order-${i}`)
    )
  );
  const sids = new Set(results.map((r) => r.diningSessionId));
  check('concurrent attaches mint exactly one dining session', sids.size === 1, [...sids].join(','));
  const tbl = (await TableModel.findOne({ _id: TABLE }).lean()) as any;
  check('table occupied with all 8 order ids', tbl?.status === 'occupied' && (tbl.activeOrderIds as string[]).length === 8);
  check('table.activeSessionId matches order session', tbl?.activeSessionId === results[0].diningSessionId);

  // ---- Test 2: late joiner gets same session ----
  const late = await attachOrderToTableSession(VENDOR, TABLE, 'audit-order-late');
  check('late order joins existing dining session', late.diningSessionId === results[0].diningSessionId);

  // ---- Test 3: free table -> new visit gets NEW session ----
  await TableModel.updateOne(
    { _id: TABLE },
    { $set: { status: 'vacant', activeOrderIds: [], activeSessionId: null } }
  );
  const next = await attachOrderToTableSession(VENDOR, TABLE, 'audit-order-next-visit');
  check('new visit mints a different dining session', !!next.diningSessionId && next.diningSessionId !== results[0].diningSessionId);

  // ---- Test 4: session token hashing / lookup / revoke semantics ----
  const token = generateCustomerSessionToken();
  const hash = hashCustomerSessionToken(token);
  check('token has tcs_ prefix and sufficient entropy', token.startsWith('tcs_') && token.length > 40);
  check('sha256 hash is hex and stable', /^[0-9a-f]{64}$/.test(hash) && hashCustomerSessionToken(token) === hash);

  const sessId = `csess-audit-${Date.now()}`;
  await CustomerSessionModel.insertOne({
    _id: sessId,
    vendorId: VENDOR,
    tokenHash: hash,
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000),
  });
  const found = (await CustomerSessionModel.findOne({ vendorId: VENDOR, tokenHash: hash }).lean()) as any;
  check('session resolvable by vendorId+tokenHash', found?._id === sessId);
  const wrongVendor = await CustomerSessionModel.findOne({ vendorId: '__other__', tokenHash: hash }).lean();
  check('vendor isolation: other vendor cannot resolve session', !wrongVendor);

  // Expired session doc still exists but must be filtered by expiry check
  await CustomerSessionModel.updateOne({ _id: sessId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  const expired = (await CustomerSessionModel.findOne({ vendorId: VENDOR, tokenHash: hash }).lean()) as any;
  check('expired session still stored (TTL lag) — caller must check expiresAt', !!expired && (expired.expiresAt as Date).getTime() <= Date.now());

  // ---- Test 5: unique tokenHash constraint ----
  let dupErr = false;
  try {
    await CustomerSessionModel.insertOne({
      _id: `${sessId}-dup`,
      vendorId: VENDOR,
      tokenHash: hash,
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000),
    });
  } catch {
    dupErr = true;
  }
  check('duplicate tokenHash rejected by unique index', dupErr);

  // ---- Test 6: trackTokenHash uniqueness on orders (fixture order) ----
  const th = crypto.randomUUID().replace(/-/g, '');
  await OrderModel.insertOne({
    _id: '__audit_order__',
    vendorId: VENDOR,
    orderNumber: 'AUDIT-1',
    orderType: 'dine_in',
    tableId: TABLE,
    items: [],
    subtotal: 0,
    total: 0,
    status: 'placed',
    paymentStatus: 'unpaid',
    paymentMethod: 'cash',
    customerName: 'Audit',
    customerSessionId: sessId,
    diningSessionId: next.diningSessionId,
    trackTokenHash: th,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const byHash = (await OrderModel.findOne({ trackTokenHash: th }).lean()) as any;
  check('order resolvable by trackTokenHash', byHash?._id === '__audit_order__');
  const bySession = await OrderModel.find({ vendorId: VENDOR, customerSessionId: sessId }).lean();
  check('order resolvable by vendorId+customerSessionId', bySession.length === 1);

  // ---- Cleanup ----
  await TableModel.deleteOne({ _id: TABLE });
  await CustomerSessionModel.deleteMany({ vendorId: VENDOR });
  await OrderModel.deleteOne({ _id: '__audit_order__' });
  const leftoverTable = await TableModel.findOne({ _id: TABLE }).lean();
  const leftoverSess = await CustomerSessionModel.countDocuments({ vendorId: VENDOR });
  const leftoverOrder = await OrderModel.findOne({ _id: '__audit_order__' }).lean();
  check('fixtures cleaned up', !leftoverTable && leftoverSess === 0 && !leftoverOrder);

  await mongoose.disconnect();
  console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
