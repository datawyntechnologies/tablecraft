import 'dotenv/config';
import mongoose from 'mongoose';
const uri = process.env.MONGODB_URI!;
await mongoose.connect(uri);
const db = mongoose.connection.db!;
for (const [coll, fields] of Object.entries({
  vendors: ['settings.restaurantName','loginEmail','loginUsername','slug','status','isDemo'],
  users: ['name','email','username','role','scope','vendorId','active'],
  customers: ['name','phone','email','vendorId'],
  orders: ['orderNumber','customerName','status','vendorId','paymentStatus','createdAt'],
  bills: ['invoiceNumber','customerName','status','vendorId','total'],
  payments: ['amountPaise','status','paymentMethod','vendorName','vendorId'],
  subscriptions: ['vendorId','planId','status','isDemo','isTrial','paymentStatus'],
  demoEnquiries: ['name','restaurantName','email','phone','status','source','demoVendorId'],
  planRecommendations: ['vendorId','status','triggerType'],
  reviews: ['customerName','rating','vendorId'],
  tables: ['number','label','vendorId','status'],
  menuItems: ['name','category','vendorId','price'],
  roles: ['name','key'],
  offers: ['title','code'],
})) {
  const docs = await db.collection(coll).find({}, {projection: Object.fromEntries(fields.map(f=>[f,1]))}).limit(50).toArray();
  console.log(`\n=== ${coll} (${docs.length}) ===`);
  for (const d of docs) console.log(' ', JSON.stringify(d));
}
await mongoose.disconnect();
