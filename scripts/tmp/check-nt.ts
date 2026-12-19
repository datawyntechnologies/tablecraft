import 'dotenv/config';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
for (const d of await db.collection('notificationTemplates').find({vendorId:'v-mxtawfhk'}).toArray())
  console.log(JSON.stringify({_id:d._id, vendorId:d.vendorId, kind:d.kind||d.type, channel:d.channel, name:d.name||d.title}, null, 0));
console.log('\nall template vendorIds:');
console.log(await db.collection('notificationTemplates').aggregate([{$group:{_id:'$vendorId',n:{$sum:1}}}]).toArray());
await mongoose.disconnect();
