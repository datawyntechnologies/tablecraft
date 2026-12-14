/**
 * Copies the SOURCE database's raw collections into the STAGING database.
 *
 * - READ-ONLY on source (production `test`).
 * - WRITE only to target (must be a *staging* db unless --allow-any-db).
 * - Idempotent: upserts by _id; never deletes anything.
 *
 * Usage:
 *   node scripts/migration/copyProdToStaging.js [--target-uri <uri>] [--dry-run]
 */
import {
  connectSource,
  connectTarget,
  logSection,
  parseArgs,
} from './lib.js';

const SOURCE_COLLECTIONS = ['tablecraftstates', 'tablecraftrealtimeevents'];

async function main() {
  const args = parseArgs();
  const dryRun = args.flags.has('dry-run');

  logSection('COPY PRODUCTION -> STAGING (raw collections)');
  console.log(`dryRun=${dryRun}`);

  const src = await connectSource(args);
  console.log(`source db: ${src.name}`);
  const tgt = await connectTarget(args);
  console.log(`target db: ${tgt.name}`);

  if (src.name === tgt.name) {
    throw new Error('Source and target are the same database — aborting.');
  }

  const report = {};
  for (const name of SOURCE_COLLECTIONS) {
    const srcCol = src.db.collection(name);
    const docs = await srcCol.find({}).toArray();
    report[name] = { sourceDocs: docs.length, copied: 0, skipped: 0 };
    console.log(`\n${name}: ${docs.length} source docs`);
    if (dryRun || docs.length === 0) continue;

    const tgtCol = tgt.db.collection(name);
    for (const doc of docs) {
      try {
        await tgtCol.replaceOne({ _id: doc._id }, doc, { upsert: true });
        report[name].copied++;
      } catch (err) {
        if (err.code === 11000) {
          report[name].skipped++;
        } else {
          throw err;
        }
      }
    }
    const tgtCount = await tgtCol.countDocuments();
    console.log(`  -> target now has ${tgtCount} docs (copied ${report[name].copied}, skipped ${report[name].skipped})`);
  }

  logSection('COPY REPORT');
  console.log(JSON.stringify(report, null, 2));

  await src.close();
  await tgt.close();
}

main().catch((e) => {
  console.error('copyProdToStaging failed:', e);
  process.exit(1);
});
