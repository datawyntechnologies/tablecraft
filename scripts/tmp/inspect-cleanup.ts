/** READ-ONLY deep inspection for cleanup review. No writes. */
import 'dotenv/config';
import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI!;
await mongoose.connect(uri);
const db = mongoose.connection.db!;
const col = (n: string) => db.collection(n);
const J = (v: unknown) => JSON.stringify(v, null, 1)?.slice(0, 3000);

// ---------- 1. Demo vendor bundle ----------
const VENDOR = 'v-demo-mxu2tmg2';
const vendor = await col('vendors').findOne({ _id: VENDOR } as any);
console.log('=== VENDOR', VENDOR, '===');
console.log(J(vendor ? { _id: vendor._id, name: (vendor as any).settings?.restaurantName ?? (vendor as any).name, status: (vendor as any).status, slug: (vendor as any).slug, createdAt: (vendor as any).createdAt, settingsKeys: Object.keys((vendor as any).settings || {}) } : null));

const owner = await col('users').findOne({ _id: 'usr-v-demo-mxu2tmg2' } as any);
console.log('=== OWNER usr-v-demo-mxu2tmg2 ===');
console.log(J(owner ? { _id: owner._id, name: (owner as any).name, email: (owner as any).email, username: (owner as any).username, role: (owner as any).role, vendorId: (owner as any).vendorId, active: (owner as any).active, createdAt: (owner as any).createdAt } : null));

// all users for this vendor (staff too)
const staff = await col('users').find({ vendorId: VENDOR } as any).toArray();
console.log(`users with vendorId=${VENDOR}: ${staff.length}`);
for (const u of staff) console.log('  -', u._id, (u as any).name, (u as any).role, 'active=' + (u as any).active);

// vendor-scoped data counts
const scoped: Record<string, unknown> = {};
for (const c of ['orders','bills','payments','customers','tables','menuItems','menuCategories','reviews','campaigns','offers','notificationLogs','saasNotifications','featureUsageDaily','planRecommendations','quotations','subscriptions','subscriptionHistory','saasCouponRedemptions','saasCouponCustomerUsage','paymentIntents','saasSubscriptionPayments','auditLogs','realtimeevents','tablecraftstates']) {
  try {
    const n = await col(c).countDocuments({ vendorId: VENDOR } as any);
    if (n > 0) scoped[c] = n;
  } catch {}
}
// some collections use vendor.id or vendor field differently — also try 'vendor'
for (const c of ['orders','bills','payments','customers','reviews','campaigns','offers','notificationLogs','saasNotifications','quotations','subscriptions','subscriptionHistory','saasCouponRedemptions','saasCouponCustomerUsage','paymentIntents','saasSubscriptionPayments']) {
  try {
    const n = await col(c).countDocuments({ vendor: VENDOR } as any);
    if (n > 0) scoped[c + ' (vendor field)'] = n;
  } catch {}
}
console.log('=== vendor-scoped record counts ===');
console.log(J(scoped));

// subscriptions for vendor
const subs = await col('subscriptions').find({ vendorId: VENDOR } as any).toArray();
console.log('=== subscriptions for demo vendor ===');
for (const s of subs) console.log(J(s).slice(0, 1500));

// ---------- 2. Orphan subscription ----------
console.log('\n=== ORPHAN SUBSCRIPTION sub-mxt7frmw-cnzrlu ===');
const orphanSub = await col('subscriptions').findOne({ _id: 'sub-mxt7frmw-cnzrlu' } as any);
console.log(J(orphanSub));
const orphanVendor = await col('vendors').findOne({ _id: 'v-demo-mxt7fr07' } as any);
console.log('vendor v-demo-mxt7fr07 exists?', !!orphanVendor);

// references to the orphan sub id and its vendor id
for (const [c, field] of [['subscriptionHistory','subscriptionId'],['saasSubscriptionPayments','subscriptionId'],['saasSubscriptionPayments','vendorId'],['payments','subscriptionId'],['quotations','subscriptionId'],['planRecommendations','subscriptionId'],['saasNotifications','subscriptionId'],['featureUsageDaily','subscriptionId'],['auditLogs','subscriptionId']]) {
  try {
    const n1 = await col(c).countDocuments({ [field]: 'sub-mxt7frmw-cnzrlu' } as any);
    const n2 = await col(c).countDocuments({ [field]: 'v-demo-mxt7fr07' } as any);
    if (n1 || n2) console.log(`  ${c}.${field}: subId=${n1} vendorId=${n2}`);
  } catch {}
}
// any doc referencing vendor v-demo-mxt7fr07 anywhere (regex scan on stringified? do targeted fields)
for (const c of ['subscriptionHistory','saasSubscriptionPayments','planRecommendations','saasNotifications','notificationLogs','notificationTemplates','quotations','payments','auditLogs','featureUsageDaily','saasCouponRedemptions','saasCouponCustomerUsage','paymentIntents']) {
  try {
    const n = await col(c).countDocuments({ $or: [{ vendorId: 'v-demo-mxt7fr07' }, { vendor: 'v-demo-mxt7fr07' }, { vendorId: { $regex: 'mxt7fr07' } }] } as any);
    if (n) console.log(`  ${c} refs v-demo-mxt7fr07: ${n}`);
  } catch {}
}

// ---------- 3. Other orphan vendor refs ----------
for (const vid of ['v-mxta91oz','v-mxtawfhk','v-conc-test']) {
  console.log(`\n=== refs to ${vid} ===`);
  console.log('vendor exists?', !!(await col('vendors').findOne({ _id: vid } as any)));
  for (const c of await col('vendors').db.listCollections().toArray().then(r=>r.map(x=>x.name))) {
    try {
      const n = await col(c).countDocuments({ $or: [{ vendorId: vid }, { vendor: vid }, { vendor_id: vid }] } as any);
      if (n) console.log(`  ${c}: ${n}`);
    } catch {}
  }
}

// demoEnquiries referencing these
for (const eid of ['v-demo-mxt7fr07']) {
  const enq = await col('demoEnquiries').find({ $or: [{ demoVendorId: eid }, { convertedVendorId: eid }, { vendorId: eid }] } as any).toArray();
  console.log(`demoEnquiries -> ${eid}:`, enq.map(e => ({ _id: e._id, status: (e as any).status, restaurantName: (e as any).restaurantName })));
}

// ---------- 4. Integrity: all subscriptions vs vendors ----------
console.log('\n=== ALL SUBSCRIPTIONS vs VENDORS ===');
const allSubs = await col('subscriptions').find({}).toArray();
const allVendors = new Set((await col('vendors').find({}).project({_id:1}).toArray()).map(v => String(v._id)));
for (const s of allSubs) {
  const vid = String((s as any).vendorId);
  console.log(`  ${s._id} vendor=${vid} exists=${allVendors.has(vid)} status=${(s as any).status} plan=${(s as any).planId||''}`);
}
// subscriptionHistory vendor refs
console.log('\n=== subscriptionHistory vendor refs ===');
const hist = await col('subscriptionHistory').find({}).toArray();
for (const h of hist) {
  const vid = String((h as any).vendorId);
  console.log(`  ${h._id} vendor=${vid} exists=${allVendors.has(vid)} action=${(h as any).action} sub=${(h as any).subscriptionId||''}`);
}
// payments/saasSubscriptionPayments vendor refs
for (const c of ['saasSubscriptionPayments','payments']) {
  const docs = await col(c).find({}).toArray();
  for (const p of docs) {
    const vid = String((p as any).vendorId);
    const sid = String((p as any).subscriptionId||'');
    const subExists = sid ? !!(await col('subscriptions').findOne({_id: sid} as any)) : 'n/a';
    console.log(`  ${c} ${p._id} vendor=${vid} exists=${allVendors.has(vid)} sub=${sid} subExists=${subExists} status=${(p as any).status}`);
  }
}
// planRecommendations + notificationTemplates orphan docs detail
for (const c of ['planRecommendations','notificationTemplates']) {
  const docs = await col(c).find({}).toArray();
  for (const d of docs) {
    const vid = String((d as any).vendorId || '');
    if (vid && !allVendors.has(vid)) console.log(`  ORPHAN ${c} ${d._id} vendor=${vid} keys=${Object.keys(d).join(',')}`);
  }
}
await mongoose.disconnect();
console.log('\nDONE');
