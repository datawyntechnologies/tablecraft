import 'dotenv/config';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
for (const d of await db.collection('notificationTemplates').find({vendorId:'v-mxta91oz'}).toArray()) console.log(d._id, d.name||d.title);
await mongoose.disconnect();
