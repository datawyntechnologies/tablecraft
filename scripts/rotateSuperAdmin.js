/**
 * ONE-OFF production super-admin password rotation runner.
 * Generates a cryptographically random password, saves it ONLY to the
 * gitignored backups/ directory, and invokes provisionSuperAdmin.js --rotate.
 * The password is never printed to stdout or logs.
 *
 * Usage: node scripts/rotateSuperAdmin.js
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const pw = `Tc9!${crypto.randomBytes(18).toString('base64url')}#xQ`;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = path.join('backups', `superadmin-credentials-${stamp}.txt`);
fs.mkdirSync('backups', { recursive: true });
fs.writeFileSync(outFile, `TableCraft Super Admin rotated credentials\nGenerated: ${new Date().toISOString()}\nUsername: superadmin\nEmail: dw@tablecraft.com\nPassword: ${pw}\n\nDELETE THIS FILE after saving to your password manager.\n`, { mode: 0o600 });

process.env.SUPER_ADMIN_EMAIL = 'dw@tablecraft.com';
process.env.SUPER_ADMIN_USERNAME = 'superadmin';
process.env.SUPER_ADMIN_PASSWORD = pw;
process.env.SUPER_ADMIN_NAME = 'Datawyn Technologies (Platform Owner)';
process.argv = [process.argv[0], 'provisionSuperAdmin.js', '--db', 'test', '--confirm-db', 'test', '--rotate'];

await import('./provisionSuperAdmin.js');
console.log(`credentials written to ${outFile} (gitignored — delete after use)`);
