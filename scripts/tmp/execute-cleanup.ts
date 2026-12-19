/** Approved cleanup ops 1-3. Backs up before deleting. */
import 'dotenv/config';
import mongoose from 'mongoose';
import { writeFileSync, mkdirSync } from 'node:fs';

const uri = process.env.MONGODB_URI!;
await mongoose.connect(uri);
const db = mongoose.connection.db!;
const col = (n: string) => db.collection(n);
const out: string[] = [];
const log = (s: string) => { out.push(s); console.log(s); };

// ---------- PRE-FLIGHT: verify exact target sets ----------
const EXPECTED_TEMPLATES = [
  'tpl-v-mxta91oz-wa-confirm','tpl-v-mxta91oz-wa-status','tpl-v-mxta91oz-em-confirm','tpl-v-mxta91oz-em-invoice',
  'tpl-v-mxtawfhk-wa-confirm','tpl-v-mxtawfhk-wa-status','tpl-v-mxtawfhk-em-confirm','tpl-v-mxtawfhk-em-invoice',
];
const tmplFilter = { _id: { $in: EXPECTED_TEMPLATES }, vendorId: { $in: ['v-mxta91oz','v-mxtawfhk'] } };
const tmplDocs = await col('notificationTemplates').find(tmplFilter as any).toArray();
log(`PRE: matched ${tmplDocs.length}/8 notificationTemplates`);
if (tmplDocs.length !== 8) { log('ABORT: template count mismatch'); process.exit(2); }
for (const d of tmplDocs) log(`  ${d._id} vendor=${d.vendorId}`);
// ensure no OTHER docs exist for these vendors beyond expected ids
const extra = await col('notificationTemplates').countDocuments({ vendorId: { $in: ['v-mxta91oz','v-mxtawfhk'] }, _id: { $nin: EXPECTED_TEMPLATES } } as any);
log(`PRE: unexpected extra templates for these vendors: ${extra}`);
if (extra !== 0) { log('ABORT: unexpected extra docs'); process.exit(2); }

const subBefore = await col('subscriptions').findOne({ _id: 'sub-mxt7frmw-cnzrlu' } as any);
log(`PRE: sub status=${subBefore?.status} vendorId=${subBefore?.vendorId}`);
if (subBefore?.status !== 'trial') { log('ABORT: sub status unexpected'); process.exit(2); }

const recBefore = await col('planRecommendations').findOne({ _id: new mongoose.Types.ObjectId('6b2576adda8e935d6147fe44') } as any);
log(`PRE: recommendation status=${recBefore?.status} vendorId=${recBefore?.vendorId}`);
if (recBefore?.status !== 'active') { log('ABORT: rec status unexpected'); process.exit(2); }

// ---------- BACKUP templates ----------
mkdirSync('backups', { recursive: true });
const backupPath = `backups/notificationTemplates-orphans-${Date.now()}.json`;
writeFileSync(backupPath, JSON.stringify(tmplDocs, null, 2));
log(`BACKUP written: ${backupPath} (${tmplDocs.length} docs)`);

// ---------- OP 1: cancel orphan subscription ----------
const note = 'Cancelled by admin cleanup: referenced vendor v-demo-mxt7fr07 no longer exists. Record retained for audit.';
const r1 = await col('subscriptions').updateOne(
  { _id: 'sub-mxt7frmw-cnzrlu', status: 'trial' },
  { $set: { status: 'cancelled', updatedAt: new Date().toISOString(), adminNotes: ((subBefore as any)?.adminNotes ? (subBefore as any).adminNotes + ' | ' : '') + note } }
);
log(`OP1 matched=${r1.matchedCount} modified=${r1.modifiedCount}`);

// ---------- OP 2: delete 8 orphan templates ----------
const r2 = await col('notificationTemplates').deleteMany(tmplFilter as any);
log(`OP2 deleted=${r2.deletedCount}`);

// ---------- OP 3: dismiss plan recommendation ----------
const r3 = await col('planRecommendations').updateOne(
  { _id: new mongoose.Types.ObjectId('6b2576adda8e935d6147fe44'), status: 'active' },
  { $set: { status: 'dismissed', updatedAt: new Date().toISOString() } }
);
log(`OP3 matched=${r3.matchedCount} modified=${r3.modifiedCount}`);

// ---------- VERIFY ----------
const subAfter = await col('subscriptions').findOne({ _id: 'sub-mxt7frmw-cnzrlu' } as any);
log(`POST: sub status=${subAfter?.status} (was trial) adminNotes=${(subAfter as any)?.adminNotes}`);
const tmplAfter = await col('notificationTemplates').countDocuments({ vendorId: { $in: ['v-mxta91oz','v-mxtawfhk'] } } as any);
log(`POST: templates remaining for dead vendors=${tmplAfter} (was 8)`);
const recAfter = await col('planRecommendations').findOne({ _id: new mongoose.Types.ObjectId('6b2576adda8e935d6147fe44') } as any);
log(`POST: recommendation status=${recAfter?.status} (was active)`);

// sanity: untouched collections spot-check
const counts = {
  vendors: await col('vendors').countDocuments({}),
  users: await col('users').countDocuments({}),
  subscriptions: await col('subscriptions').countDocuments({}),
  subscriptionHistory: await col('subscriptionHistory').countDocuments({}),
  payments: await col('payments').countDocuments({}),
  orders: await col('orders').countDocuments({}),
  bills: await col('bills').countDocuments({}),
  customers: await col('customers').countDocuments({}),
  notificationLogs: await col('notificationLogs').countDocuments({}),
  notificationTemplates: await col('notificationTemplates').countDocuments({}),
  planRecommendations: await col('planRecommendations').countDocuments({}),
  demoVendorStatus: (await col('vendors').findOne({_id:'v-demo-mxu2tmg2'} as any) as any)?.status,
  liveVendorStatus: (await col('vendors').findOne({_id:'v-mxksakwi'} as any) as any)?.status,
};
log('FINAL counts: ' + JSON.stringify(counts));

writeFileSync('scripts/tmp/cleanup-result.txt', out.join('\n'));
await mongoose.disconnect();
console.log('DONE');
