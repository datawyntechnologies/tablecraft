/**
 * Table Craft — mask customer PII in the STAGING database.
 *
 * Replaces names, phones, emails and addresses with deterministic hashes so
 * that equality-based relationships (customer matching, order->bill->log
 * joins, review linkage) still validate, while real PII is removed.
 *
 * STAGING ONLY — hard guard: target db name must contain "staging".
 * Idempotent: masking an already-masked value is a no-op-ish rewrite.
 *
 * Usage: node scripts/migration/maskStagingPII.js [--dry-run]
 */
import crypto from 'crypto';
import { connectTarget, logSection, parseArgs } from './lib.js';

const mask = (v) =>
  typeof v === 'string' && v.length > 0
    ? `m-${crypto.createHash('sha256').update(v).digest('hex').slice(0, 12)}`
    : v;

const PII_FIELDS = ['customerName', 'customerPhone', 'customerEmail', 'deliveryAddress', 'recipient'];

async function maskCollection(col, fields, extra = {}) {
  const docs = await col.find({}).toArray();
  let changed = 0;
  for (const d of docs) {
    const set = {};
    for (const f of fields) {
      if (typeof d[f] === 'string' && d[f] && !d[f].startsWith('m-')) set[f] = mask(d[f]);
    }
    for (const [path, fn] of Object.entries(extra)) {
      set[path] = fn(d);
    }
    if (Object.keys(set).length) {
      await col.updateOne({ _id: d._id }, { $set: set });
      changed++;
    }
  }
  return { total: docs.length, changed };
}

async function main() {
  const args = parseArgs();
  const dryRun = args.flags.has('dry-run');
  const conn = await connectTarget(args); // hard staging guard
  const db = conn.db;
  console.log(`db: ${db.databaseName}  mode: ${dryRun ? 'DRY-RUN' : 'MASK'}`);

  logSection('MASKING CUSTOMER PII');
  const report = {};

  const jobs = [
    ['customers', ['name', 'phone', 'email']],
    ['orders', PII_FIELDS],
    ['bills', PII_FIELDS],
    ['reviews', PII_FIELDS],
    ['notificationLogs', ['recipient']],
  ];

  for (const [name, fields] of jobs) {
    const col = db.collection(name);
    if (dryRun) {
      const n = await col.countDocuments({ $or: fields.map((f) => ({ [f]: { $exists: true, $nin: [null, ''] } })) });
      report[name] = { candidates: n };
      console.log(`  ${name}: ~${n} docs with PII fields`);
    } else {
      report[name] = await maskCollection(col, fields);
      console.log(`  ${name}: masked ${report[name].changed}/${report[name].total}`);
    }
  }

  // notificationLogs.messagePreview may embed customer names — replace content.
  if (!dryRun) {
    const r = await db.collection('notificationLogs').updateMany(
      { messagePreview: { $exists: true, $ne: '[masked]' } },
      { $set: { messagePreview: '[masked]' } }
    );
    console.log(`  notificationLogs.messagePreview: masked ${r.modifiedCount}`);
  }

  // paymentIntents.draft embeds order customer fields.
  const intents = db.collection('paymentIntents');
  if (!dryRun) {
    const docs = await intents.find({ 'draft.customerName': { $exists: true } }).toArray();
    for (const d of docs) {
      const draft = { ...d.draft };
      for (const f of ['customerName', 'customerPhone', 'customerEmail']) {
        if (typeof draft[f] === 'string') draft[f] = mask(draft[f]);
      }
      await intents.updateOne({ _id: d._id }, { $set: { draft } });
    }
    console.log(`  paymentIntents.draft: masked ${docs.length}`);
  } else {
    console.log(`  paymentIntents.draft: ${await intents.countDocuments({ 'draft.customerName': { $exists: true } })} docs`);
  }

  // users: mask email for vendor-scope accounts (staff + owner). Keep
  // username (login identifier needed for staging auth tests).
  const users = db.collection('users');
  if (!dryRun) {
    const docs = await users.find({ scope: 'vendor', email: { $exists: true, $nin: [null, ''] } }).toArray();
    let n = 0;
    for (const d of docs) {
      if (String(d.email).startsWith('m-')) continue;
      const m = mask(d.email);
      await users.updateOne({ _id: d._id }, { $set: { email: m, emailKey: m } });
      n++;
    }
    console.log(`  users(vendor).email: masked ${n}`);
  } else {
    console.log(`  users(vendor).email: ${await users.countDocuments({ scope: 'vendor', email: { $exists: true, $nin: [null, ''] } })} docs`);
  }

  // vendors.loginEmail (owner contact) — mask, keep loginUsername.
  const vendors = db.collection('vendors');
  if (!dryRun) {
    const docs = await vendors.find({ loginEmail: { $exists: true, $nin: [null, ''] } }).toArray();
    for (const d of docs) {
      if (String(d.loginEmail).startsWith('m-')) continue;
      await vendors.updateOne({ _id: d._id }, { $set: { loginEmail: mask(d.loginEmail) } });
    }
    console.log(`  vendors.loginEmail: masked ${docs.length}`);
  }

  logSection('MASK REPORT');
  console.log(JSON.stringify(report, null, 2));
  await conn.close();
}

main().catch((e) => {
  console.error('maskStagingPII failed:', e);
  process.exit(1);
});
