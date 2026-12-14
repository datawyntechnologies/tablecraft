/**
 * READ-ONLY database inspector for Table Craft.
 *
 * Connects to MongoDB (MONGODB_URI env or --uri flag), inspects the
 * `tablecraftstates` primary document and `tablecraftrealtimeevents`,
 * and prints a full structural + referential + financial report.
 *
 * Performs ZERO writes. Safe to run against production.
 *
 * Usage:
 *   node scripts/migration/inspectDatabase.js [--uri <mongodb-uri>] [--db <name>]
 */
import 'dotenv/config';
import mongoose from 'mongoose';

const args = process.argv.slice(2);
function argValue(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}
const uri = argValue('--uri') || process.env.MONGODB_URI;
const dbOverride = argValue('--db');

if (!uri) {
  console.error('MONGODB_URI is not set and no --uri provided.');
  process.exit(1);
}

const PAYLOAD_KEYS = [
  'platformSettings',
  'superAdmins',
  'vendors',
  'tables',
  'menuItems',
  'orders',
  'bills',
  'customers',
  'notificationTemplates',
  'notificationLogs',
  'campaigns',
  'reviews',
  'vendorRoles',
  'vendorUsers',
];

const out = [];
function log(...a) {
  const line = a.join(' ');
  out.push(line);
  console.log(line);
}
function section(t) {
  log('\n' + '='.repeat(72));
  log(' ' + t);
  log('='.repeat(72));
}

function dupIds(list, label) {
  const seen = new Map();
  const dups = [];
  for (const item of list || []) {
    const id = item?.id;
    if (id == null) {
      dups.push({ problem: 'missing id', item: safe(item) });
      continue;
    }
    if (seen.has(id)) dups.push({ problem: 'duplicate id', id });
    seen.set(id, (seen.get(id) || 0) + 1);
  }
  log(`  ${label}: ${list?.length ?? 0} records, ${dups.length} id problems`);
  for (const d of dups.slice(0, 10)) log('    !', JSON.stringify(d).slice(0, 300));
  return dups;
}

function safe(v, depth = 0) {
  if (v == null || depth > 3) return v;
  if (Array.isArray(v)) return `[${v.length} items]`;
  if (typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === 'passwordHash') o[k] = '<redacted>';
      else if (typeof val === 'object' && val !== null) o[k] = safe(val, depth + 1);
      else o[k] = val;
    }
    return o;
  }
  return v;
}

async function main() {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  const conn = mongoose.connection;
  const dbName = dbOverride || conn.name;
  log(`Connected. Database: ${dbName}`);
  const db = conn.db;

  // ---- collections & indexes ----
  section('COLLECTIONS & INDEXES');
  const collections = await db.listCollections().toArray();
  for (const c of collections) {
    const name = c.name;
    const count = await db.collection(name).countDocuments();
    log(`\nCollection: ${name}  (docs: ${count})`);
    try {
      const idx = await db.collection(name).indexes();
      for (const i of idx) {
        const ttl = i.expireAfterSeconds !== undefined ? `  TTL=${i.expireAfterSeconds}s` : '';
        log(`  index: ${i.name}  key=${JSON.stringify(i.key)}${i.unique ? ' UNIQUE' : ''}${ttl}`);
      }
    } catch (e) {
      log('  (could not list indexes:', e.message, ')');
    }
  }

  // ---- primary state doc ----
  section('tablecraftstates PRIMARY DOCUMENT');
  const stateCol = db.collection('tablecraftstates');
  const stateDocs = await stateCol.find({}).toArray();
  log(`Documents in tablecraftstates: ${stateDocs.length}`);
  const primary = stateDocs.find((d) => d.key === 'primary') || stateDocs[0];
  if (!primary) {
    log('NO primary document found — nothing to migrate.');
    await mongoose.disconnect();
    return;
  }
  log(`key=${primary.key}  rev=${primary.rev}  createdAt=${primary.createdAt}  updatedAt=${primary.updatedAt}  _id=${primary._id}`);
  const p = primary.payload || {};
  log(`payload keys present: ${Object.keys(p).join(', ')}`);

  // ---- embedded array counts ----
  section('EMBEDDED ARRAY COUNTS');
  const counts = {};
  for (const k of PAYLOAD_KEYS) {
    const v = p[k];
    if (Array.isArray(v)) {
      counts[k] = v.length;
      log(`  ${k}: ${v.length}`);
    } else if (v && typeof v === 'object') {
      counts[k] = '(object)';
      log(`  ${k}: object with keys [${Object.keys(v).slice(0, 20).join(', ')}]`);
    } else {
      counts[k] = v === undefined ? '(missing)' : typeof v;
      log(`  ${k}: ${counts[k]}`);
    }
  }

  // ---- platformSettings detail ----
  section('platformSettings FIELDS');
  if (p.platformSettings) {
    for (const [k, v] of Object.entries(p.platformSettings)) {
      const t = Array.isArray(v) ? `array(${v.length})` : typeof v === 'object' && v ? `object{${Object.keys(v).join(',')}}` : JSON.stringify(v)?.slice(0, 80);
      log(`  ${k}: ${t}`);
    }
  }

  // ---- duplicate / missing IDs per array ----
  section('ID INTEGRITY (embedded arrays)');
  const idMaps = {};
  for (const k of PAYLOAD_KEYS) {
    if (Array.isArray(p[k])) {
      idMaps[k] = new Map((p[k] || []).filter((x) => x && x.id != null).map((x) => [x.id, x]));
      dupIds(p[k], k);
    }
  }

  // ---- referential integrity ----
  section('REFERENTIAL INTEGRITY');
  const vendorIds = new Set((p.vendors || []).map((v) => v.id));
  const tableIds = new Set((p.tables || []).map((t) => t.id));
  const orderIds = new Set((p.orders || []).map((o) => o.id));
  const billIds = new Set((p.bills || []).map((b) => b.id));
  const roleIds = new Set((p.vendorRoles || []).map((r) => r.id));
  const customerKeys = new Set(
    (p.customers || []).flatMap((c) => [
      c.phone ? `${c.vendorId}:p:${c.phone.trim()}` : null,
      c.email ? `${c.vendorId}:e:${c.email.trim().toLowerCase()}` : null,
      `${c.vendorId}:n:${(c.name || '').trim().toLowerCase()}`,
    ].filter(Boolean))
  );

  const problems = [];
  const chk = (cond, msg) => { if (!cond) problems.push(msg); };

  for (const [label, list, idKey, refSet] of [
    ['tables.vendorId', p.tables, 'vendorId', vendorIds],
    ['menuItems.vendorId', p.menuItems, 'vendorId', vendorIds],
    ['orders.vendorId', p.orders, 'vendorId', vendorIds],
    ['bills.vendorId', p.bills, 'vendorId', vendorIds],
    ['customers.vendorId', p.customers, 'vendorId', vendorIds],
    ['notificationTemplates.vendorId', p.notificationTemplates, 'vendorId', vendorIds],
    ['notificationLogs.vendorId', p.notificationLogs, 'vendorId', vendorIds],
    ['campaigns.vendorId', p.campaigns, 'vendorId', vendorIds],
    ['reviews.vendorId', p.reviews, 'vendorId', vendorIds],
    ['vendorRoles.vendorId', p.vendorRoles, 'vendorId', vendorIds],
    ['vendorUsers.vendorId', p.vendorUsers, 'vendorId', vendorIds],
  ]) {
    for (const item of list || []) {
      chk(refSet.has(item[idKey]), `${label}: ${item.id} -> missing vendor ${item[idKey]}`);
    }
  }

  // tables: unique vendorId+number
  const tblKeys = new Set();
  for (const t of p.tables || []) {
    const k = `${t.vendorId}:${(t.number || '').toLowerCase()}`;
    chk(!tblKeys.has(k), `tables: duplicate vendorId+number ${k}`);
    tblKeys.add(k);
  }

  // orders -> tables / bills
  for (const o of p.orders || []) {
    if (o.tableId) chk(tableIds.has(o.tableId), `orders.${o.id}.tableId -> missing table ${o.tableId}`);
    if (o.billId) chk(billIds.has(o.billId), `orders.${o.id}.billId -> missing bill ${o.billId}`);
  }
  for (const t of p.tables || []) {
    for (const oid of t.activeOrderIds || []) {
      chk(orderIds.has(oid), `tables.${t.id}.activeOrderIds -> missing order ${oid}`);
    }
  }
  // bills -> orders
  for (const b of p.bills || []) {
    for (const oid of b.orderIds || []) {
      chk(orderIds.has(oid), `bills.${b.id}.orderIds -> missing order ${oid}`);
    }
  }
  // vendorUsers -> roles
  for (const u of p.vendorUsers || []) {
    chk(roleIds.has(u.roleId), `vendorUsers.${u.id}.roleId -> missing role ${u.roleId}`);
  }
  // reviews -> orders (orderId optional)
  for (const r of p.reviews || []) {
    if (r.orderId) chk(orderIds.has(r.orderId), `reviews.${r.id}.orderId -> missing order ${r.orderId}`);
  }
  // notificationLogs -> orders/campaigns (optional refs)
  for (const l of p.notificationLogs || []) {
    if (l.orderId) chk(orderIds.has(l.orderId), `notificationLogs.${l.id}.orderId -> missing order ${l.orderId}`);
    if (l.campaignId) chk((p.campaigns || []).some((c) => c.id === l.campaignId), `notificationLogs.${l.id}.campaignId -> missing campaign`);
  }

  log(`\nReferential problems found: ${problems.length}`);
  for (const pr of problems.slice(0, 40)) log('  !', pr);
  if (problems.length > 40) log(`  ... and ${problems.length - 40} more`);

  // ---- financial totals ----
  section('FINANCIAL TOTALS');
  const sum = (arr, f) => (arr || []).reduce((s, x) => s + (Number(x[f]) || 0), 0);
  const money = (n) => `₹${n.toFixed(2)}`;

  const orders = p.orders || [];
  const bills = p.bills || [];
  log(`orders: ${orders.length} | bills: ${bills.length}`);
  log(`  order.total sum (all):        ${money(sum(orders, 'total'))}`);
  log(`  order.total sum (non-cancel): ${money(sum(orders.filter((o) => o.status !== 'cancelled'), 'total'))}`);
  log(`  order.subtotal sum:           ${money(sum(orders, 'subtotal'))}`);
  log(`  order.taxAmount sum:          ${money(sum(orders, 'taxAmount'))}`);
  log(`  order.discountAmount sum:     ${money(sum(orders, 'discountAmount'))}`);
  log(`  bill.total sum:               ${money(sum(bills, 'total'))}`);
  log(`  bill.subtotal sum:            ${money(sum(bills, 'subtotal'))}`);
  log(`  bill.taxAmount sum:           ${money(sum(bills, 'taxAmount'))}`);
  log(`  bill.discountAmount sum:      ${money(sum(bills, 'discountAmount'))}`);

  // per-order internal consistency: subtotal - discount + tax + deliveryFee ~= total
  let badTotals = 0;
  for (const o of orders) {
    const expect = (o.subtotal || 0) - (o.discountAmount || 0) + (o.taxAmount || 0) + (o.deliveryFee || 0);
    if (Math.abs(expect - (o.total || 0)) > 0.05) {
      badTotals++;
      if (badTotals <= 10) log(`  ! order ${o.id} total mismatch: computed ${expect.toFixed(2)} vs stored ${o.total}`);
    }
  }
  log(`  orders failing total-consistency check: ${badTotals}`);

  // payment status distribution
  const payDist = {};
  for (const o of orders) payDist[o.paymentStatus || 'undefined'] = (payDist[o.paymentStatus || 'undefined'] || 0) + 1;
  log(`  order.paymentStatus distribution: ${JSON.stringify(payDist)}`);
  const modeDist = {};
  for (const b of bills) modeDist[b.paymentMode || 'undefined'] = (modeDist[b.paymentMode || 'undefined'] || 0) + 1;
  log(`  bill.paymentMode distribution:   ${JSON.stringify(modeDist)}`);

  // bills without matching paid order / orders paid without bill
  const paidNoBill = orders.filter((o) => o.paymentStatus === 'paid' && !o.billId);
  const billOrderIds = new Set(bills.flatMap((b) => b.orderIds || []));
  const orphanPaid = paidNoBill.filter((o) => !billOrderIds.has(o.id));
  log(`  paid orders with no billId field: ${paidNoBill.length}`);
  log(`  paid orders not referenced by any bill.orderIds: ${orphanPaid.length}`);
  for (const o of orphanPaid.slice(0, 10)) log(`    ! order ${o.id} (${o.orderNumber}) total=${o.total} txn=${o.paymentTransactionId || '-'}`);

  // duplicate business numbers
  const dupCheck = (list, field, label) => {
    const m = new Map();
    for (const x of list || []) {
      const k = x[field];
      if (!k) continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
    const d = [...m.entries()].filter(([, c]) => c > 1);
    log(`  ${label} duplicate ${field}: ${d.length ? JSON.stringify(d.slice(0, 10)) : 'none'}`);
  };
  dupCheck(orders, 'orderNumber', 'orders');
  dupCheck(bills, 'billNumber', 'bills');

  // ---- sample field inventory (union of keys per array) ----
  section('FIELD INVENTORY (union of keys)');
  for (const k of PAYLOAD_KEYS) {
    if (!Array.isArray(p[k]) || p[k].length === 0) continue;
    const keys = new Set();
    for (const item of p[k]) Object.keys(item || {}).forEach((kk) => keys.add(kk));
    log(`  ${k}: [${[...keys].sort().join(', ')}]`);
  }

  // ---- vendors detail ----
  section('VENDORS DETAIL');
  for (const v of p.vendors || []) {
    log(`  vendor ${v.id} slug=${v.slug} status=${v.status} email=${v.loginEmail} user=${v.loginUsername} hasPw=${Boolean(v.passwordHash)}`);
    log(`    settings keys: [${Object.keys(v.settings || {}).join(', ')}]`);
    log(`    entitlements: ${JSON.stringify(safe(v.entitlements))}`);
    log(`    menuCategories: ${JSON.stringify(v.settings?.menuCategories || null)}`);
    log(`    specialOffers: ${(v.settings?.specialOffers || []).length} | offerPopup.enabled=${v.settings?.offerPopup?.enabled}`);
  }

  // ---- realtime events ----
  section('REALTIME EVENTS');
  const rtCol = db.collection('tablecraftrealtimeevents');
  const rtTotal = await rtCol.countDocuments();
  const rtNow = await rtCol.countDocuments({ createdAt: { $gt: new Date(Date.now() - 15 * 60 * 1000) } });
  log(`tablecraftrealtimeevents total docs: ${rtTotal} | non-expired (~15min TTL): ${rtNow}`);
  const rtSample = await rtCol.find({}).sort({ createdAt: -1 }).limit(3).toArray();
  for (const e of rtSample) {
    log(`  sample: type=${e.type} vendorId=${e.vendorId} orderId=${e.orderId} rooms=${JSON.stringify(e.rooms)} createdAt=${e.createdAt}`);
  }
  const rtTypes = await rtCol.aggregate([{ $group: { _id: '$type', n: { $sum: 1 } } }]).toArray();
  log(`  event types: ${JSON.stringify(rtTypes)}`);

  // ---- other collections content check ----
  section('OTHER COLLECTIONS CONTENT');
  for (const c of collections) {
    if (['tablecraftstates', 'tablecraftrealtimeevents'].includes(c.name)) continue;
    const cnt = await db.collection(c.name).countDocuments();
    if (cnt > 0) {
      const sample = await db.collection(c.name).findOne();
      log(`  ${c.name}: ${cnt} docs — sample keys: [${Object.keys(sample || {}).join(', ')}]`);
    }
  }

  // ---- summary JSON ----
  section('MIGRATION INPUT SUMMARY (JSON)');
  log(JSON.stringify({
    database: dbName,
    stateRev: primary.rev,
    counts,
    referentialProblems: problems.length,
    ordersTotalSum: Number(sum(orders, 'total').toFixed(2)),
    billsTotalSum: Number(sum(bills, 'total').toFixed(2)),
    realtimeEventsTotal: rtTotal,
    realtimeEventsLive: rtNow,
  }, null, 2));

  await mongoose.disconnect();
}

main().catch((e) => {
  console.error('Inspection failed:', e);
  process.exit(1);
});
