/**
 * Table Craft — Super Admin provisioning / credential rotation.
 *
 * SECURITY MODEL
 *  - Credentials come ONLY from environment variables. Nothing is hardcoded.
 *  - Default target is the staging database. Touching any other database
 *    requires --db <name> AND --confirm-db <name> (must match exactly).
 *  - Never overwrites an existing super_admin unless --rotate is passed.
 *  - --rotate updates ONLY the passwordHash of the existing admin doc;
 *    it does not change email/username/name or create duplicates.
 *
 * Env vars:
 *   SUPER_ADMIN_EMAIL     (required)
 *   SUPER_ADMIN_USERNAME  (required)
 *   SUPER_ADMIN_PASSWORD  (required, min 12 chars)
 *   SUPER_ADMIN_NAME      (optional, default "Platform Administrator")
 *
 * Usage:
 *   # staging (default)
 *   SUPER_ADMIN_EMAIL=... SUPER_ADMIN_USERNAME=... SUPER_ADMIN_PASSWORD=... \
 *     node scripts/provisionSuperAdmin.js
 *
 *   # production (explicit, during approved maintenance window)
 *   SUPER_ADMIN_... node scripts/provisionSuperAdmin.js \
 *     --db test --confirm-db test
 *
 *   # rotate password on an existing account
 *   SUPER_ADMIN_PASSWORD=<new> node scripts/provisionSuperAdmin.js \
 *     --db test --confirm-db test --rotate
 */
import crypto from 'crypto';
import 'dotenv/config';
import mongoose from 'mongoose';
import { parseArgs, uriForDb, getTargetUri } from './migration/lib.js';

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

async function main() {
  const args = parseArgs();
  const rotate = args.flags.has('rotate');
  const dryRun = args.flags.has('dry-run');

  const email = process.env.SUPER_ADMIN_EMAIL?.trim();
  const username = process.env.SUPER_ADMIN_USERNAME?.trim();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME?.trim() || 'Platform Administrator';

  if (!email || !username || !password) {
    throw new Error('SUPER_ADMIN_EMAIL, SUPER_ADMIN_USERNAME and SUPER_ADMIN_PASSWORD are required.');
  }
  if (password.length < 12) {
    throw new Error('SUPER_ADMIN_PASSWORD must be at least 12 characters.');
  }

  // Resolve target DB.
  let uri = getTargetUri(args); // defaults to tablecraft_staging
  const dbFlag = args.values.db;
  if (dbFlag) uri = uriForDb(process.env.MONGODB_URI || uri, dbFlag);
  const dbName = new URL(uri).pathname.replace(/^\//, '').split('/')[0] || 'test';

  if (!/staging/i.test(dbName)) {
    const confirm = args.values['confirm-db'];
    if (!confirm || confirm !== dbName) {
      throw new Error(
        `SAFETY STOP: target db is "${dbName}". Re-run with --db ${dbName} --confirm-db ${dbName} to proceed.`
      );
    }
    console.log(`WARNING: provisioning against NON-staging database "${dbName}"`);
  }
  console.log(`target db: ${dbName}  mode: ${rotate ? 'ROTATE password' : 'PROVISION'}${dryRun ? ' (dry-run)' : ''}`);

  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
  const users = conn.db.collection('users');
  const existing = await users.findOne({ scope: 'platform', role: 'super_admin' });

  if (existing && !rotate) {
    console.log(`super_admin already exists (_id=${existing._id}, username=${existing.username}) — no changes made.`);
    console.log('Use --rotate to update the passwordHash only.');
    await conn.close();
    return;
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);

  if (rotate && existing) {
    if (dryRun) {
      console.log(`[dry-run] would rotate passwordHash for ${existing._id}`);
    } else {
      await users.updateOne(
        { _id: existing._id },
        { $set: { passwordHash, updatedAt: now } }
      );
      console.log(`password rotated for ${existing._id} (${existing.username})`);
    }
  } else {
    const doc = {
      _id: existing?._id || 'admin-1',
      scope: 'platform',
      role: 'super_admin',
      name,
      username,
      usernameKey: username.toLowerCase(),
      email,
      emailKey: email.toLowerCase(),
      passwordHash,
      active: true,
      ord: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (dryRun) {
      console.log('[dry-run] would upsert:', JSON.stringify({ ...doc, passwordHash: '<redacted>' }));
    } else {
      await users.replaceOne({ _id: doc._id }, doc, { upsert: true });
      console.log(`super_admin provisioned: _id=${doc._id} username=${username} email=${email}`);
    }
  }

  await conn.close();
}

main().catch((e) => {
  console.error('provisionSuperAdmin failed:', e.message || e);
  process.exit(1);
});
