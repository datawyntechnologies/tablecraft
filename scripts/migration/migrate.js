/**
 * Table Craft — payload -> collections migration.
 *
 * Reads the `tablecraftstates` document (key:"primary") from the TARGET
 * database and writes the normalized collection set alongside it.
 *
 * - Writes ONLY to the target DB, which must be a *staging* database
 *   (name must contain "staging") unless --allow-any-db is passed.
 * - Idempotent: every write is an upsert keyed on deterministic _id.
 * - Read-only with respect to the source collections: `tablecraftstates`
 *   and `tablecraftrealtimeevents` are never modified or deleted.
 * - Document transformation lives in migrationCore.js (shared with
 *   syncDelta.js so incremental sync produces identical documents).
 *
 * Usage:
 *   node scripts/migration/migrate.js [--dry-run] [--target-uri <uri>]
 */
import {
  connectTarget,
  logSection,
  parseArgs,
} from './lib.js';
import { computeMigrationDocs, upsertMany } from './migrationCore.js';

const stats = {
  collections: {},
  warnings: [],
  errors: [],
  orphans: { billsToOrders: [], reviewsToOrders: [], logsToOrders: [] },
};

function bump(col, n = 1) {
  stats.collections[col] = (stats.collections[col] || 0) + n;
}

function warn(msg) {
  stats.warnings.push(msg);
  console.log(`  ! ${msg}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const args = parseArgs();
  const dryRun = args.flags.has('dry-run');
  const startedAt = new Date();

  logSection('TABLECRAFT MIGRATION: payload -> collections');
  console.log(`dryRun=${dryRun}`);

  const conn = await connectTarget(args);
  const db = conn.db;
  console.log(`connected to db: ${db.databaseName}`);

  const stateCol = db.collection('tablecraftstates');
  const stateDoc = await stateCol.findOne({ key: 'primary' });
  if (!stateDoc || !stateDoc.payload) {
    throw new Error('No tablecraftstates document with key="primary" found in target DB.');
  }
  const payload = stateDoc.payload;
  const vendors = payload.vendors || [];
  console.log(`source rev=${stateDoc.rev} vendors=${vendors.length}`);

  // Deterministic fallback timestamp from the payload revision so re-runs
  // are byte-identical (idempotent).
  const fallbackNow = stateDoc.updatedAt ? new Date(stateDoc.updatedAt) : startedAt;
  const nowIso = (Number.isNaN(fallbackNow.getTime()) ? startedAt : fallbackNow).toISOString();
  const { docs, warnings, orphans } = computeMigrationDocs(payload, nowIso);
  for (const w of warnings) warn(w);
  stats.orphans = orphans;
  console.log(`orphans: bills->orders=${orphans.billsToOrders.length} reviews->orders=${orphans.reviewsToOrders.length} logs->orders=${orphans.logsToOrders.length}`);

  // ===========================================================================
  // Upsert every computed collection
  // ===========================================================================
  const ordered = [
    'platformsettings', 'vendors', 'users', 'roles', 'tables',
    'menuCategories', 'menuItems', 'orders', 'bills', 'payments',
    'customers', 'reviews', 'campaigns',
    'notificationTemplates', 'notificationLogs',
  ];
  for (const name of ordered) {
    const col = docs.get(name) || [];
    logSection(`${name}`);
    if (!dryRun) await upsertMany(db.collection(name), col);
    bump(name, col.length);
  }

  // ===========================================================================
  // realtimeevents — copy non-expired docs from tablecraftrealtimeevents
  // ===========================================================================
  logSection('realtimeevents');
  const rtSrc = db.collection('tablecraftrealtimeevents');
  const rtDocs = await rtSrc.find({}).toArray();
  const cutoff = Date.now() - 15 * 60 * 1000;
  const rtLive = rtDocs.filter((d) => {
    const t = d.createdAt instanceof Date ? d.createdAt.getTime() : Date.parse(d.createdAt);
    return Number.isFinite(t) && t > cutoff;
  });
  const rtTarget = rtLive.map((d) => ({ ...d, _id: d._id }));
  if (!dryRun && rtTarget.length) await upsertMany(db.collection('realtimeevents'), rtTarget);
  bump('realtimeevents', rtTarget.length);
  console.log(`realtimeevents: ${rtDocs.length} source docs, ${rtTarget.length} non-expired copied (rest left to TTL)`);

  // ===========================================================================
  // counters — seed seq=0 docs so sequences start cleanly.
  // replaceOne upsert preserves any non-zero seq already present? NO —
  // replacement would reset it. Only insert when missing.
  // ===========================================================================
  logSection('counters');
  const counterDocs = [];
  for (const v of vendors) {
    counterDocs.push({ _id: `${v.id}:order`, vendorId: v.id, kind: 'order', seq: 0 });
    counterDocs.push({ _id: `${v.id}:bill`, vendorId: v.id, kind: 'bill', seq: 0 });
  }
  if (!dryRun && counterDocs.length) {
    await db.collection('counters').bulkWrite(
      counterDocs.map((d) => ({
        updateOne: { filter: { _id: d._id }, update: { $setOnInsert: d }, upsert: true },
      })),
      { ordered: false }
    );
  }
  bump('counters', counterDocs.length);

  // Ensure every target collection exists (even when source arrays are empty)
  // so schemas/indexes are materialized deterministically.
  for (const name of [
    'platformsettings', 'vendors', 'users', 'roles', 'tables', 'menuCategories',
    'menuItems', 'orders', 'bills', 'payments', 'paymentIntents', 'customers',
    'reviews', 'campaigns', 'notificationTemplates', 'notificationLogs',
    'auditLogs', 'subscriptions', 'subscriptionPlans', 'offers',
    'realtimeevents', 'counters', 'migrationstate',
  ]) {
    try {
      await db.createCollection(name);
    } catch (e) {
      if (e.code !== 48) throw e; // 48 = NamespaceExists
    }
  }

  // ===========================================================================
  // migrationstate checkpoint
  // ===========================================================================
  const finishedAt = new Date();
  const stateStats = {
    dryRun,
    collections: stats.collections,
    warnings: stats.warnings.length,
    errors: stats.errors.length,
    orphans: {
      billsToOrders: stats.orphans.billsToOrders.length,
      reviewsToOrders: stats.orphans.reviewsToOrders.length,
      logsToOrders: stats.orphans.logsToOrders.length,
    },
  };
  if (!dryRun) {
    await db.collection('migrationstate').updateOne(
      { _id: `run-${finishedAt.toISOString()}` },
      { $set: { phase: 'complete', stats: stateStats, orphans: stats.orphans, startedAt, finishedAt } },
      { upsert: true }
    );
  }

  // ===========================================================================
  // Report
  // ===========================================================================
  logSection('MIGRATION REPORT');
  for (const [col, n] of Object.entries(stats.collections)) {
    console.log(`  ${col.padEnd(24)} ${n}`);
  }
  console.log(`warnings: ${stats.warnings.length}`);
  if (stats.errors.length) console.log(`errors: ${stats.errors.length}`);

  await conn.client.close();
  process.exit(stats.errors.length ? 1 : 0);
}

main().catch((e) => {
  console.error('MIGRATION FAILED:', e.message);
  process.exit(1);
});
