/**
 * Shared helpers for Table Craft migration scripts.
 *
 * Safety model:
 *  - Scripts NEVER default to the production database for writes.
 *  - The target DB name must contain "staging" unless --allow-any-db is passed.
 *  - Source reads default to MONGODB_URI (production, read-only usage only).
 */
import 'dotenv/config';
import mongoose from 'mongoose';

export const PROD_DB_NAME = 'test';
export const STAGING_DB_NAME = 'tablecraft_staging';

export function parseArgs(argv = process.argv.slice(2)) {
  const args = { flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        args.values[key] = argv[++i];
      } else {
        args.flags.add(key);
      }
    }
  }
  return args;
}

/**
 * Resolve a MongoDB URI for a specific database name by swapping the path
 * component of an existing URI. Works for mongodb:// and mongodb+srv://.
 */
export function uriForDb(baseUri, dbName) {
  const u = new URL(baseUri);
  // pathname is like "/test" or "/test?options" — URL keeps query separate
  u.pathname = `/${dbName}`;
  return u.toString();
}

export function getSourceUri(args) {
  return args.values['source-uri'] || process.env.MONGODB_URI;
}

export function getTargetUri(args) {
  if (args.values['target-uri']) return args.values['target-uri'];
  if (process.env.STAGING_MONGODB_URI) return process.env.STAGING_MONGODB_URI;
  const base = process.env.MONGODB_URI;
  if (!base) throw new Error('MONGODB_URI is required to derive the staging URI.');
  return uriForDb(base, STAGING_DB_NAME);
}

/**
 * Connect to the TARGET database with a hard staging guard.
 * Throws unless the resolved db name contains "staging" or the caller
 * explicitly passed --allow-any-db.
 */
export async function connectTarget(args, { allowAnyDb = false } = {}) {
  const uri = getTargetUri(args);
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
  const name = conn.name;
  const isStaging = /staging/i.test(name);
  if (!isStaging && !allowAnyDb && !args.flags.has('allow-any-db')) {
    await conn.close();
    throw new Error(
      `SAFETY STOP: target database is "${name}", not a staging database. ` +
        `Pass --allow-any-db only if you are certain.`
    );
  }
  if (!isStaging) {
    console.warn(`WARNING: writing to non-staging database "${name}" (--allow-any-db)`);
  }
  return conn;
}

/** Connect READ-ONLY to the source (production) database. */
export async function connectSource(args) {
  const uri = getSourceUri(args);
  if (!uri) throw new Error('MONGODB_URI (or --source-uri) is required for the source.');
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
  return conn;
}

export function oidLike(id) {
  return id != null && String(id).length > 0;
}

export function logSection(t) {
  console.log(`\n${'='.repeat(70)}\n ${t}\n${'='.repeat(70)}`);
}
