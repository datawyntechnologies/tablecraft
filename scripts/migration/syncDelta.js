/**
 * Table Craft — incremental payload -> collections SYNC (inserts, updates,
 * AND deletes).
 *
 * Unlike migrate.js (upsert-only), this script reconciles the normalized
 * collections against the CURRENT `tablecraftstates` payload, including
 * removing collection documents whose source records were deleted.
 *
 * Safety model:
 *  - DEFAULT MODE IS DRY-RUN. Writes require --apply.
 *  - Staging is the default target (db name must contain "staging").
 *  - Production requires ALL of: --prod --apply --confirm-prod <dbName>
 *    where <dbName> must equal the connected database name.
 *  - Deletes are always scoped: explicit _id allow-lists computed from the
 *    payload, never a bare collection-wide deleteMany.
 *  - Platform/global records are never deleted (platformsettings, users with
 *    scope:"platform", and any non-payload-derived collection).
 *  - Non-payload-derived collections (realtimeevents, counters,
 *    paymentIntents, auditLogs, subscriptions, offers, migrationstate,
 *    tablecraftstates*) are never touched.
 *  - Idempotent: a second run with no payload drift reports 0 changes.
 *
 * Usage:
 *   node scripts/migration/syncDelta.js [--dry-run] [--apply]
 *   node scripts/migration/syncDelta.js --prod --apply --confirm-prod test
 */
import mongoose from 'mongoose';
import { connectTarget, logSection, parseArgs } from './lib.js';
import { computeMigrationDocs, stripUndef } from './migrationCore.js';

/**
 * Collections reconciled against the payload.
 * deleteScope controls how stale docs are selected:
 *  - 'vendor':      {_id: {$in: staleIds}, vendorId: {$exists: true, $ne: null}}
 *                   (vendor-scoped entities; docs missing vendorId are
 *                   reported but NEVER deleted)
 *  - 'vendorStrict': additionally requires vendorId to be a known payload
 *                   vendor — used for users (staff/owners) so platform users
 *                   can never be touched even if scope field is wrong.
 *  - 'global':      {_id: {$in: staleIds}} — only for `vendors`, where every
 *                   doc is payload-derived by definition.
 *  - 'upsertOnly':  never delete (platformsettings singleton).
 */
const SYNCED_COLLECTIONS = {
  platformsettings:       { deleteScope: 'upsertOnly' },
  vendors:                { deleteScope: 'global' },
  users:                  { deleteScope: 'vendorStrict' },
  roles:                  { deleteScope: 'vendor' },
  tables:                 { deleteScope: 'vendor' },
  menuCategories:         { deleteScope: 'vendor' },
  menuItems:              { deleteScope: 'vendor' },
  orders:                 { deleteScope: 'vendor' },
  bills:                  { deleteScope: 'vendor' },
  payments:               { deleteScope: 'vendor' },
  customers:              { deleteScope: 'vendor' },
  reviews:                { deleteScope: 'vendor' },
  campaigns:              { deleteScope: 'vendor' },
  notificationTemplates:  { deleteScope: 'vendor' },
  notificationLogs:       { deleteScope: 'vendor' },
};

// Collections deliberately NOT synced (not payload-derived / ephemeral /
// operational): realtimeevents, counters, paymentIntents, auditLogs,
// subscriptions, subscriptionPlans, offers, migrationstate, tablecraftstates,
// tablecraftrealtimeevents, tablecraftstates_backup.

function deleteFilterFor(scope, staleIds, vendorIds) {
  const base = { _id: { $in: staleIds } };
  switch (scope) {
    case 'global':
      return base;
    case 'vendor':
      return { ...base, vendorId: { $exists: true, $nin: [null, ''] } };
    case 'vendorStrict':
      return { ...base, scope: 'vendor', vendorId: { $in: [...vendorIds] } };
    case 'upsertOnly':
      return null;
    default:
      throw new Error(`unknown deleteScope ${scope}`);
  }
}

/** Deterministic deep-equal via stable stringify (sorted keys, Date-aware). */
function stableStringify(v) {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
}
const docsEqual = (a, b) => stableStringify(a) === stableStringify(b);

async function main() {
  const args = parseArgs();
  const apply = args.flags.has('apply');
  const isProd = args.flags.has('prod');
  const startedAt = new Date();

  logSection('TABLECRAFT SYNC-DELTA: payload -> collections (incl. deletes)');
  console.log(`mode=${apply ? 'APPLY' : 'DRY-RUN'}  target=${isProd ? 'PRODUCTION' : 'staging(default)'}`);

  // --- target resolution + production guardrails ---
  let conn;
  if (isProd) {
    if (!apply) {
      console.log('note: --prod without --apply is a read-only dry-run against production.');
    }
    const uri = args.values['target-uri'] || process.env.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI required for --prod.');
    conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
    const dbName = conn.name;
    const confirm = args.values['confirm-prod'];
    if (apply && confirm !== dbName) {
      await conn.close();
      throw new Error(
        `SAFETY STOP: --apply against production requires --confirm-prod ${dbName} ` +
        `(got: ${confirm ?? 'nothing'}).`
      );
    }
    console.log(`connected to PRODUCTION db: ${dbName}`);
  } else {
    conn = await connectTarget(args);
    console.log(`connected to db: ${conn.name}`);
  }
  const db = conn.db;

  // --- load payload ---
  const stateDoc = await db.collection('tablecraftstates').findOne({ key: 'primary' });
  if (!stateDoc || !stateDoc.payload) {
    throw new Error('No tablecraftstates document with key="primary" found.');
  }
  const payload = stateDoc.payload;
  console.log(`source rev=${stateDoc.rev} updatedAt=${stateDoc.updatedAt}`);

  // Deterministic fallback timestamp: derived from the payload's own
  // updatedAt so identical payloads always produce identical documents
  // (keeps the sync idempotent — no per-run timestamp churn).
  const fallbackNow = (stateDoc.updatedAt ? new Date(stateDoc.updatedAt) : startedAt);
  const nowIso = (Number.isNaN(fallbackNow.getTime()) ? startedAt : fallbackNow).toISOString();
  const { docs, warnings, orphans, vendorIds } = computeMigrationDocs(payload, nowIso);
  for (const w of warnings) console.log(`  ! ${w}`);
  console.log(`orphans: bills->orders=${orphans.billsToOrders.length} reviews->orders=${orphans.reviewsToOrders.length} logs->orders=${orphans.logsToOrders.length}`);

  const vendorIdList = [...vendorIds];
  const totals = { inserts: 0, updates: 0, deletes: 0, unchanged: 0, skippedUnscoped: 0 };
  const deleteReport = [];

  for (const [colName, cfg] of Object.entries(SYNCED_COLLECTIONS)) {
    const expected = docs.get(colName) || [];
    const expectedIds = new Set(expected.map((d) => d._id));
    const col = db.collection(colName);

    // existing docs (full — needed for change detection + delete scoping)
    const existing = await col.find({}).toArray();
    const existingById = new Map(existing.map((d) => [String(d._id), d]));
    const existingIds = new Set(existingById.keys());

    const expectedClean = expected.map((d) => stripUndef(d));
    const inserts = expectedClean.filter((d) => !existingIds.has(d._id));
    const updates = expectedClean.filter((d) => {
      const cur = existingById.get(d._id);
      return cur && !docsEqual(cur, d);
    });
    const unchanged = expectedClean.length - inserts.length - updates.length;
    const staleIds = [...existingIds].filter((id) => !expectedIds.has(id));

    // docs that would be stale but fail the delete scope -> report only
    let scopedStale = staleIds;
    let skipped = [];
    if (cfg.deleteScope === 'vendor' || cfg.deleteScope === 'vendorStrict') {
      const byId = new Map(existing.map((d) => [String(d._id), d]));
      scopedStale = [];
      skipped = [];
      for (const id of staleIds) {
        const d = byId.get(id);
        const ok = cfg.deleteScope === 'vendor'
          ? d && d.vendorId != null && d.vendorId !== ''
          : d && d.scope === 'vendor' && vendorIds.has(d.vendorId);
        (ok ? scopedStale : skipped).push(id);
      }
    }

    // apply phase — only write docs that are new or actually differ
    let ins = 0, upd = 0, del = 0;
    if (apply) {
      const toWrite = [...inserts, ...updates];
      const res = toWrite.length
        ? await col.bulkWrite(
            toWrite.map((d) => ({
              replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true },
            })),
            { ordered: false }
          )
        : { upsertedCount: 0, modifiedCount: 0 };
      ins = res.upsertedCount || 0;
      upd = res.modifiedCount || 0;

      if (scopedStale.length) {
        const filter = deleteFilterFor(cfg.deleteScope, scopedStale, vendorIds);
        const delRes = await col.deleteMany(filter);
        del = delRes.deletedCount || 0;
      }
    } else {
      ins = inserts.length;
      upd = updates.length;
    }

    totals.inserts += ins;
    totals.updates += upd;
    totals.deletes += del;
    totals.unchanged += unchanged;
    totals.skippedUnscoped += skipped.length;

    const line = `${colName.padEnd(24)} expected=${String(expected.length).padStart(4)} ` +
      `existing=${String(existing.length).padStart(4)} ` +
      `+${ins} ~${upd} -${del} =${unchanged}` +
      (skipped.length ? `  SKIPPED-UNSCOPED=${skipped.length}` : '');
    console.log(`  ${line}`);
    for (const id of scopedStale) deleteReport.push({ collection: colName, _id: id, scope: cfg.deleteScope });
    for (const id of skipped) {
      console.log(`    ! skipped stale doc ${colName}/${id} (fails delete scope — manual review)`);
    }
  }

  logSection('SYNC-DELTA REPORT');
  console.log(`mode: ${apply ? 'APPLY' : 'DRY-RUN (no writes performed)'}`);
  console.log(`inserts=${totals.inserts} updates=${totals.updates} deletes=${totals.deletes} unchanged=${totals.unchanged} skippedUnscoped=${totals.skippedUnscoped}`);
  if (deleteReport.length) {
    console.log(`\nrecords that ${apply ? 'were' : 'would be'} deleted:`);
    for (const d of deleteReport) console.log(`  - ${d.collection}/${d._id} [${d.scope}]`);
  } else {
    console.log('no stale records — collections match payload');
  }

  await conn.close();
  process.exit(0);
}

main().catch(async (e) => {
  console.error('SYNC-DELTA FAILED:', e.message);
  process.exit(1);
});
