import type mongoose from 'mongoose';
import { CounterModel } from './models.js';
import { ambientSession } from './tx.js';

/**
 * Atomically increment a per-vendor sequence. Safe under concurrency via
 * findOneAndUpdate + $inc upsert. Joins the ambient transaction session
 * when inside withTransaction().
 */
export async function nextSequence(
  vendorId: string,
  kind: 'order' | 'bill'
): Promise<number> {
  const id = `${vendorId}:${kind}`;
  const session = ambientSession();
  const doc = await CounterModel.findOneAndUpdate(
    { _id: id },
    {
      $inc: { seq: 1 },
      $setOnInsert: { vendorId, kind },
    },
    { upsert: true, new: true, session: session ?? undefined, lean: true }
  );
  return (doc as { seq: number } | null)?.seq ?? 1;
}

/** Format helpers matching the business-number conventions. */
export function formatOrderNumber(year: number, seq: number): string {
  return `ORD-${year}-${String(seq).padStart(4, '0')}`;
}

export function formatBillNumber(year: number, seq: number): string {
  return `INV-${year}-${String(seq).padStart(4, '0')}`;
}

/** Seed a counter to at least `minSeq` without going backwards. */
export async function ensureCounterAtLeast(
  vendorId: string,
  kind: 'order' | 'bill',
  minSeq: number,
  session?: mongoose.ClientSession
): Promise<void> {
  const id = `${vendorId}:${kind}`;
  await CounterModel.updateOne(
    { _id: id, seq: { $lt: minSeq } },
    { $set: { seq: minSeq, vendorId, kind } },
    { upsert: true, session }
  );
}
