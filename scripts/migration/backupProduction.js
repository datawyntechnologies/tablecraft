/**
 * Table Craft — PRODUCTION logical backup (read-only on source).
 *
 * Dumps EVERY collection in the source database to timestamped BSON files
 * (one file per collection, BSON-serialized {docs:[...]} envelope — preserves
 * ObjectId/Date/Binary types exactly), writes a manifest with SHA-256
 * checksums, then RESTORES into a scratch database and verifies
 * counts + checksums before reporting success.
 *
 * - Source: MONGODB_URI (production `test`) — READ ONLY (find/aggregate only).
 * - Restore target: `tablecraft_staging_restore` (scratch, staging-named).
 * - Nothing in production is modified.
 *
 * Usage:
 *   node scripts/migration/backupProduction.js [--out <dir>] [--skip-verify]
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { BSON } from 'bson';
import { connectSource, connectTarget, logSection, parseArgs, uriForDb } from './lib.js';

async function dumpCollection(col) {
  const docs = await col.find({}).toArray();
  const payload = BSON.serialize({ docs });
  return { docs, payload };
}

async function main() {
  const args = parseArgs();
  const skipVerify = args.flags.has('skip-verify');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = args.values.out || path.join('backups', `prod-${stamp}`);
  fs.mkdirSync(outDir, { recursive: true });

  logSection('PRODUCTION BACKUP (read-only source)');
  const src = await connectSource(args);
  console.log(`source db: ${src.name}`);

  const collections = await src.db.listCollections().toArray();
  const names = collections.map((c) => c.name).sort();
  console.log(`collections found: ${names.length}`);

  const manifest = {
    timestamp: new Date().toISOString(),
    sourceDb: src.name,
    outDir,
    collections: {},
  };

  for (const name of names) {
    const { docs, payload } = await dumpCollection(src.db.collection(name));
    const file = path.join(outDir, `${name}.bson`);
    fs.writeFileSync(file, payload);
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    manifest.collections[name] = { count: docs.length, bytes: payload.length, sha256: sha };
    console.log(`  ${name}: ${docs.length} docs, ${payload.length} bytes`);
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nbackup written to ${outDir}`);

  // ------------------------------------------------------------ verify
  if (!skipVerify) {
    logSection('RESTORE VERIFICATION -> tablecraft_staging_restore');
    const restoreUri = uriForDb(process.env.MONGODB_URI, 'tablecraft_staging_restore');
    const { default: mongoose } = await import('mongoose');
    const rconn = await mongoose.createConnection(restoreUri, { serverSelectionTimeoutMS: 10000 }).asPromise();
    console.log(`restore db: ${rconn.name}`);

    let allOk = true;
    for (const name of names) {
      const file = path.join(outDir, `${name}.bson`);
      const env = BSON.deserialize(fs.readFileSync(file));
      const docs = env.docs || [];
      const rcol = rconn.db.collection(name);
      await rcol.deleteMany({});
      if (docs.length) await rcol.insertMany(docs, { ordered: false });
      const count = await rcol.countDocuments();
      // checksum restored docs by re-serializing in natural order
      const restored = await rcol.find({}).sort({ _id: 1 }).toArray();
      const reser = BSON.serialize({ docs: restored });
      const rsha = crypto.createHash('sha256').update(reser).digest('hex');
      // source checksum was insertion-order; compare counts + doc-level hash instead
      const srcSorted = [...docs].sort((a, b) => String(a._id).localeCompare(String(b._id)));
      const sreser = BSON.serialize({ docs: srcSorted });
      const ssha = crypto.createHash('sha256').update(sreser).digest('hex');
      const ok = count === docs.length && rsha === ssha;
      if (!ok) allOk = false;
      console.log(`  ${name}: restored=${count}/${docs.length} checksum=${ok ? 'OK' : 'MISMATCH'}`);
    }
    await rconn.close();
    if (!allOk) {
      console.error('RESTORE VERIFICATION FAILED — do NOT proceed with migration.');
      process.exit(2);
    }
    console.log('restore verification PASSED');
  }

  await src.close();
  logSection('BACKUP COMPLETE');
  console.log(JSON.stringify({ outDir, timestamp: manifest.timestamp, collections: Object.keys(manifest.collections).length }, null, 2));
}

main().catch((e) => {
  console.error('backupProduction failed:', e);
  process.exit(1);
});
