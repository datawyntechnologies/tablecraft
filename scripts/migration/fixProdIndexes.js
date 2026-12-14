/**
 * Table Craft — PRODUCTION index correction (explicitly authorized).
 *
 * Replaces three sparse unique indexes with partialFilterExpression versions:
 *   users:    scope_1_usernameKey_1, scope_1_emailKey_1
 *   payments: vendorId_1_transactionId_1
 *
 * Sparse unique indexes treat `null` as an indexed value; docs with missing
 * credential/transaction fields would collide. Partial indexes only cover
 * docs where the field is a string — matching server/models.ts exactly.
 *
 * SAFETY: verifies current index specs before dropping; drops ONLY the three
 * named indexes; creates ONLY the three validated replacements. All other
 * indexes/collections untouched.
 *
 * Usage: node scripts/migration/fixProdIndexes.js [--dry-run]
 */
import { connectSource, logSection, parseArgs } from './lib.js';

const FIXES = [
  {
    collection: 'users',
    name: 'scope_1_usernameKey_1',
    key: { scope: 1, usernameKey: 1 },
    options: { unique: true, partialFilterExpression: { usernameKey: { $type: 'string' } } },
  },
  {
    collection: 'users',
    name: 'scope_1_emailKey_1',
    key: { scope: 1, emailKey: 1 },
    options: { unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } },
  },
  {
    collection: 'payments',
    name: 'vendorId_1_transactionId_1',
    key: { vendorId: 1, transactionId: 1 },
    options: { unique: true, partialFilterExpression: { transactionId: { $type: 'string' } } },
  },
];

async function main() {
  const args = parseArgs();
  const dryRun = args.flags.has('dry-run');
  const conn = await connectSource(args); // production, read + targeted writes
  console.log(`db: ${conn.name}  mode: ${dryRun ? 'DRY-RUN' : 'APPLY'}`);
  if (conn.name !== 'test') {
    console.log('note: connected db is not "test" — proceeding anyway (source-uri override?)');
  }

  for (const fix of FIXES) {
    const col = conn.db.collection(fix.collection);
    const indexes = await col.indexes();
    const existing = indexes.find((i) => i.name === fix.name);
    logSection(`${fix.collection}.${fix.name}`);

    if (!existing) {
      console.log('  index absent — will create');
    } else {
      const isSparse = !!existing.sparse;
      const hasPartial = !!existing.partialFilterExpression;
      console.log(`  existing: key=${JSON.stringify(existing.key)} unique=${!!existing.unique} sparse=${isSparse} partial=${hasPartial}`);
      if (!isSparse && hasPartial) {
        console.log('  already correct — skipping');
        continue;
      }
      if (dryRun) {
        console.log('  [dry-run] would dropIndex + createIndex');
        continue;
      }
      await col.dropIndex(fix.name);
      console.log('  dropped sparse index');
    }

    if (!dryRun) {
      await col.createIndex(fix.key, { ...fix.options, name: fix.name });
      const after = (await col.indexes()).find((i) => i.name === fix.name);
      console.log(`  created: ${JSON.stringify(after?.key)} partial=${JSON.stringify(after?.partialFilterExpression)}`);
    }
  }

  await conn.close();
  console.log('\nindex correction complete');
}

main().catch((e) => {
  console.error('fixProdIndexes failed:', e);
  process.exit(1);
});
