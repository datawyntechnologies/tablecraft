/**
 * Dev server pinned to the tablecraft_staging database.
 * Derives the staging URI from MONGODB_URI and overrides before server boot.
 * Usage: npx tsx scripts/dev-staging.ts   (PORT env still respected)
 */
import 'dotenv/config';

const base = process.env.STAGING_MONGODB_URI || process.env.MONGODB_URI;
if (!base) throw new Error('MONGODB_URI (or STAGING_MONGODB_URI) is required');

let uri = base;
if (!process.env.STAGING_MONGODB_URI) {
  const u = new URL(base);
  u.pathname = '/tablecraft_staging';
  uri = u.toString();
}
const dbName = new URL(uri).pathname.replace(/^\//, '').split('/')[0];
if (!/staging/i.test(dbName)) {
  throw new Error(`SAFETY STOP: refusing to serve staging dev server on db "${dbName}"`);
}
process.env.MONGODB_URI = uri;
process.env.PORT = process.env.PORT || '3100';
console.log(`[dev-staging] database = ${dbName}`);

await import('../server.js');
