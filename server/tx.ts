import { AsyncLocalStorage } from 'async_hooks';
import mongoose from 'mongoose';

/**
 * Transaction context propagated via AsyncLocalStorage so existing store
 * functions can join an ambient transaction without signature changes.
 *
 * Usage:
 *   await withTransaction(async () => {
 *     await addBill(bill);          // automatically uses the session
 *     await updateOrder(...);
 *   });
 */
const txStore = new AsyncLocalStorage<mongoose.ClientSession>();

/** Current ambient session, if inside withTransaction(). */
export function ambientSession(): mongoose.ClientSession | undefined {
  return txStore.getStore();
}

/**
 * Run fn inside a MongoDB transaction. Retries on transient errors via
 * session.withTransaction (which re-invokes the callback on
 * TransientTransactionError / UnknownTransactionError commit failures).
 */
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await txStore.run(session, fn);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
