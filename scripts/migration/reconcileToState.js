/**
 * Table Craft — ROLLBACK: reconstruct the `tablecraftstates` payload document
 * from the normalized collections.
 *
 * Purpose: if the new architecture must be rolled back, the legacy single-doc
 * store can be rebuilt losslessly because every migrated document preserves
 * its original string _id, all embedded snapshots, and ISO timestamps.
 *
 * SAFETY
 *  - Default mode is DRY-RUN: rebuilds the payload in memory, deep-diffs it
 *    against the existing source document, prints a report. Writes nothing.
 *  - --write replaces the `key:"primary"` document in `tablecraftstates`,
 *    but FIRST saves the current doc to `tablecraftstates_backup_<ts>`.
 *  - Target must be a *staging* database unless --allow-any-db is passed.
 *  - This script does NOT drop the new collections — they remain inert.
 *
 * Usage:
 *   node scripts/migration/reconcileToState.js            # dry-run + diff
 *   node scripts/migration/reconcileToState.js --write    # perform rollback
 */
import { connectTarget, logSection, parseArgs } from './lib.js';

// Fields added by the migration that must NOT leak back into the payload.
const MIGRATION_ONLY_FIELDS = new Set([
  'ord', 'categoryId', 'usernameKey', 'emailKey', 'displayOrder', 'normalizedName',
]);

// User-doc fields that must not leak into embedded payload shapes.
const USER_DOC_ONLY = new Set(['scope', 'role', 'ord', 'usernameKey', 'emailKey']);

/** superAdmins embed only {id,email,username,name,passwordHash}. */
function domSuperAdmin(u) {
  return {
    id: u._id,
    email: u.email,
    username: u.username,
    name: u.name,
    passwordHash: u.passwordHash,
  };
}

/** vendorUsers embed the VendorUser shape (no scope/role/ord/keys). */
function domVendorUser(u) {
  const out = {};
  for (const [k, v] of Object.entries(u)) {
    if (k === '_id' || USER_DOC_ONLY.has(k)) continue;
    out[k] = v;
  }
  return { ...out, id: u._id };
}

function dom(doc) {
  if (!doc) return undefined;
  const { _id, ...rest } = doc;
  const out = {};
  for (const [k, v] of Object.entries(rest)) {
    if (MIGRATION_ONLY_FIELDS.has(k)) continue;
    out[k] = v;
  }
  return { ...out, id: _id ?? doc.id };
}

function domMany(docs) {
  return (docs || []).map(dom);
}

/** Stable deep-diff: returns list of human-readable differences. */
function diffPayloads(src, rebuilt, path = '', diffs = [], max = 200) {
  if (diffs.length >= max) return diffs;
  if (Array.isArray(src) && Array.isArray(rebuilt)) {
    if (src.length !== rebuilt.length) {
      diffs.push(`${path}: array length ${src.length} -> ${rebuilt.length}`);
      return diffs;
    }
    // Order-insensitive compare for entity arrays keyed by id.
    const keyOf = (x) => x?.id ?? x?._id;
    const srcMap = new Map(src.map((x) => [keyOf(x), x]));
    const rbMap = new Map(rebuilt.map((x) => [keyOf(x), x]));
    for (const [k, v] of srcMap) {
      if (!rbMap.has(k)) { diffs.push(`${path}: missing id ${k}`); continue; }
      diffPayloads(v, rbMap.get(k), `${path}[${k}]`, diffs, max);
    }
    for (const k of rbMap.keys()) {
      if (!srcMap.has(k)) diffs.push(`${path}: extra id ${k}`);
    }
    return diffs;
  }
  if (src && rebuilt && typeof src === 'object' && typeof rebuilt === 'object'
      && !Array.isArray(src) && !Array.isArray(rebuilt)) {
    const keys = new Set([...Object.keys(src), ...Object.keys(rebuilt)]);
    for (const k of keys) {
      diffPayloads(src[k], rebuilt[k], path ? `${path}.${k}` : k, diffs, max);
    }
    return diffs;
  }
  const a = JSON.stringify(src);
  const b = JSON.stringify(rebuilt);
  if (a !== b) diffs.push(`${path || '(root)'}: ${a} -> ${b}`);
  return diffs;
}

async function main() {
  const args = parseArgs();
  const write = args.flags.has('write');
  const conn = await connectTarget(args);
  const db = conn.db;
  console.log(`db: ${db.databaseName}  mode: ${write ? 'WRITE (rollback)' : 'DRY-RUN'}`);

  const col = (n) => db.collection(n);

  // ---- read all collections ---------------------------------------------
  const [settings, vendors, users, roles, tables, menuItems, orders, bills,
         customers, reviews, campaigns, templates, logs] = await Promise.all([
    col('platformsettings').findOne({ key: 'primary' }),
    col('vendors').find({}).sort({ ord: 1, createdAt: 1 }).toArray(),
    col('users').find({}).sort({ ord: 1, _id: 1 }).toArray(),
    col('roles').find({}).sort({ ord: 1, _id: 1 }).toArray(),
    col('tables').find({}).sort({ ord: 1, _id: 1 }).toArray(),
    col('menuItems').find({}).sort({ ord: 1, _id: 1 }).toArray(),
    col('orders').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    col('bills').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    col('customers').find({}).sort({ totalSpend: -1, _id: 1 }).toArray(),
    col('reviews').find({}).sort({ createdAt: -1, _id: -1 }).toArray(),
    col('campaigns').find({}).sort({ createdAt: -1, _id: -1 }).toArray(),
    col('notificationTemplates').find({}).sort({ _id: 1 }).toArray(),
    col('notificationLogs').find({}).sort({ createdAt: -1, _id: -1 }).toArray(),
  ]);

  // ---- rebuild payload ----------------------------------------------------
  const platformSettings = settings?.settings || {};

  const ownerUsers = users.filter((u) => u.scope === 'vendor' && u.role === 'vendor_owner');
  const ownerByVendor = new Map(ownerUsers.map((u) => [u.vendorId, u]));

  const rebuiltVendors = vendors.map((v) => {
    const owner = ownerByVendor.get(v._id);
    return {
      ...dom(v),
      // legacy payload carried the credential on the vendor doc — restore it
      // from the canonical users record so old auth keeps working.
      ...(owner?.passwordHash ? { passwordHash: owner.passwordHash } : {}),
    };
  });

  const payload = {
    platformSettings,
    superAdmins: users.filter((u) => u.scope === 'platform').map(domSuperAdmin),
    vendors: rebuiltVendors,
    tables: domMany(tables),
    menuItems: domMany(menuItems),
    orders: domMany(orders),
    bills: domMany(bills),
    customers: domMany(customers),
    notificationTemplates: domMany(templates),
    notificationLogs: domMany(logs),
    campaigns: domMany(campaigns),
    reviews: domMany(reviews),
    vendorRoles: domMany(roles),
    vendorUsers: users.filter((u) => u.scope === 'vendor' && u.role === 'staff').map(domVendorUser),
  };

  // superAdmins/vendorUsers need their original embedded shape — dom() gives
  // {id,...} which matches SuperAdminAccount/VendorUser (passwordHash kept).

  // ---- diff against the existing source doc -------------------------------
  logSection('RECONCILED PAYLOAD vs SOURCE tablecraftstates');
  const srcDoc = await col('tablecraftstates').findOne({ key: 'primary' });
  const srcPayload = srcDoc?.payload || {};
  const diffs = diffPayloads(srcPayload, payload);
  console.log(`diff count: ${diffs.length}`);
  diffs.slice(0, 60).forEach((d) => console.log(`  ${d}`));
  if (diffs.length > 60) console.log(`  ... and ${diffs.length - 60} more`);

  // ---- summary counts ------------------------------------------------------
  logSection('RECONCILED COUNTS');
  for (const [k, v] of Object.entries(payload)) {
    console.log(`  ${k}: ${Array.isArray(v) ? v.length : '(object)'}`);
  }

  if (write) {
    if (!srcDoc) throw new Error('No source doc to replace — aborting write.');
    const backupId = `backup-${new Date().toISOString()}`;
    await col('tablecraftstates_backup').insertOne({ _id: backupId, savedAt: new Date(), doc: srcDoc });
    await col('tablecraftstates').replaceOne(
      { key: 'primary' },
      { key: 'primary', payload, rev: (srcDoc.rev || 0) + 1, reconciledAt: new Date().toISOString() },
      { upsert: true }
    );
    console.log(`\nROLLBACK WRITTEN. Previous doc saved to tablecraftstates_backup/${backupId}`);
  } else {
    console.log('\nDry-run only. Re-run with --write to perform the rollback.');
  }

  await conn.close();
}

main().catch((e) => {
  console.error('reconcileToState failed:', e);
  process.exit(1);
});
