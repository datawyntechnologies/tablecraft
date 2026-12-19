import 'dotenv/config';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
const vendorIds = new Set((await db.collection('vendors').find({},{projection:{_id:1}}).toArray()).map(d=>String(d._id)));
console.log('live vendors:', [...vendorIds]);
const seen = new Map<string, Set<string>>();
for (const coll of (await db.collection('vendors').listCollections ? [] : [])) {}
const cols = (await db.listCollections().toArray()).map(c=>c.name);
for (const coll of cols) {
  if (coll==='vendors') continue;
  const docs = await db.collection(coll).find({vendorId:{$exists:true}},{projection:{vendorId:1}}).limit(50000).toArray();
  for (const d of docs) {
    const v = String(d.vendorId);
    if (!vendorIds.has(v)) {
      if (!seen.has(coll)) seen.set(coll, new Set());
      seen.get(coll)!.add(v);
    }
  }
}
for (const [coll, vs] of seen) console.log(`ORPHAN refs in ${coll}:`, [...vs]);
await mongoose.disconnect();
