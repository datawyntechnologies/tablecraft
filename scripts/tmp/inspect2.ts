import 'dotenv/config';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
const col = (n:string)=>db.collection(n);
const J=(v:unknown)=>JSON.stringify(v,null,1)?.slice(0,2500);

const v:any = await col('vendors').findOne({_id:'v-demo-mxu2tmg2'} as any);
console.log('VENDOR:', J({_id:v?._id, slug:v?.slug, status:v?.status, createdAt:v?.createdAt, name:v?.settings?.restaurantName, plan:v?.subscription, suspended:v?.suspendedAt}));

// demo enquiry that sourced it
const enq = await col('demoEnquiries').findOne({_id:'enq-mxu2qwyx-ihl53g'} as any);
console.log('ENQUIRY:', J(enq?{_id:enq._id,status:enq.status,restaurantName:enq.restaurantName,demoVendorId:enq.demoVendorId,convertedVendorId:enq.convertedVendorId,convertedAt:enq.convertedAt}:null));
const enq2 = await col('demoEnquiries').findOne({_id:'enq-mxt7dl73-ziqlma'} as any);
console.log('ENQUIRY2 (orphan source):', J(enq2?{_id:enq2._id,status:enq2.status,restaurantName:enq2.restaurantName,demoVendorId:enq2.demoVendorId,convertedAt:enq2.convertedAt}:null));

// notificationLogs by vendor
const nl = await col('notificationLogs').aggregate([{$group:{_id:'$vendorId',n:{$sum:1}}}]).toArray();
console.log('notificationLogs by vendor:', J(nl));

// saasNotifications any?
console.log('saasNotifications count:', await col('saasNotifications').countDocuments({}));
// auditLogs?
console.log('auditLogs count:', await col('auditLogs').countDocuments({}));

// orphan sub: check scheduled jobs / renewal references in code later; check saasSubscriptionPayments for vendor
console.log('saasSubPayments for v-demo-mxt7fr07:', await col('saasSubscriptionPayments').countDocuments({vendorId:'v-demo-mxt7fr07'} as any));
console.log('saasSubPayments for v-demo-mxu2tmg2:', await col('saasSubscriptionPayments').countDocuments({vendorId:'v-demo-mxu2tmg2'} as any));
console.log('saasCouponRedemptions demo vendor:', await col('saasCouponRedemptions').countDocuments({vendorId:'v-demo-mxu2tmg2'} as any));
// featureUsageDaily sample for demo vendor
const fu = await col('featureUsageDaily').find({vendorId:'v-demo-mxu2tmg2'} as any).limit(3).toArray();
console.log('featureUsageDaily demo:', J(fu.map(f=>({_id:f._id,date:f.date,featureKey:f.featureKey,usageCount:f.usageCount}))));
// planRecommendations for live vendors
const pr = await col('planRecommendations').find({}).toArray();
console.log('planRecommendations all:', J(pr.map(p=>({_id:p._id,vendorId:p.vendorId,status:p.status,triggerType:p.triggerType,dedupeKey:p.dedupeKey}))));
// v-conc-test history details
const h = await col('subscriptionHistory').find({vendorId:'v-conc-test'} as any).toArray();
console.log('v-conc-test history:', J(h));
// check users table for conc-test or other test staff
const users = await col('users').find({}).project({_id:1,email:1,username:1,role:1,vendorId:1,active:1}).toArray();
console.log('ALL USERS:', J(users));
await mongoose.disconnect();
