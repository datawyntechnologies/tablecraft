import 'dotenv/config';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
const ids = ['v-conc-test','v-demo-mxt7fr07','v-mxtawfhk','enq-mxt7dl73-ziqlma'];
const fields = ['vendorId','demoVendorId','enquiryId','customerId','subscriptionId','couponId'];
for (const coll of (await db.listCollections().toArray()).map(c=>c.name)) {
  for (const f of fields) {
    for (const id of ids) {
      const n = await db.collection(coll).countDocuments({[f]: id});
      if (n) console.log(`${coll}.${f} = ${id} → ${n}`);
    }
  }
  // also _id matches
  for (const id of ids) {
    const n = await db.collection(coll).countDocuments({_id: id});
    if (n) console.log(`${coll}._id = ${id} → ${n}`);
  }
}
// demo enquiries full list
console.log('\ndemoEnquiries:');
for (const d of await db.collection('demoEnquiries').find({}).toArray()) console.log(' ', d._id, d.name, d.restaurantName, d.status, '→demoVendor:', d.demoVendorId);
await mongoose.disconnect();
