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

// Tri-state probe result: undefined = not yet probed, true/false = known.
let txSupported: boolean | undefined;
let txProbePromise: Promise<boolean> | null = null;

function isTransactionUnsupportedError(err: unknown): boolean {
  const msg = (err as Error)?.message || '';
  return /transaction|sharded cluster|not supported|Transaction numbers/i.test(msg);
}

/**
 * Probe once whether this deployment supports multi-document transactions.
 * Uses a real (but empty) transaction against the admin database so the
 * result reflects the actual cluster capability, not just connectivity.
 */
async function probeTransactionSupport(): Promise<boolean> {
  if (txSupported !== undefined) return txSupported;
  txProbePromise ??= (async () => {
    try {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          /* empty transaction — capability check only */
        });
        txSupported = true;
      } finally {
        await session.endSession();
      }
    } catch (err) {
      if (!isTransactionUnsupportedError(err)) {
        // Ambiguous failure (e.g. network) — don't silently downgrade to
        // non-atomic writes. Surface the error and allow a later retry.
        txProbePromise = null;
        throw err;
      }
      txSupported = false;
      console.warn('MongoDB transactions unsupported on this deployment — writes will run without atomicity.');
    }
    return txSupported;
  })();
  return txProbePromise;
}

/**
 * Run fn inside a MongoDB transaction when the deployment supports it.
 *
 * Safety model:
 *  - On transaction-capable clusters, session.withTransaction provides
 *    retry on transient errors and atomic commit/rollback.
 *  - On deployments without transaction support (probed once, cached), fn
 *    runs directly. Callers must keep multi-write callbacks idempotent so a
 *    mid-way failure can be safely retried by the caller.
 *  - Unexpected transaction errors are rethrown — never silently swallowed.
 */
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const supported = await probeTransactionSupport();
  if (!supported) {
    return fn();
  }
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await txStore.run(session, fn);
    });
    return result;
  } catch (err) {
    if (
      isTransactionUnsupportedError(err) &&
      !/UnknownTransactionCommitResult/i.test((err as Error)?.message || '')
    ) {
      // Cluster advertised support but rejected this transaction because
      // transactions are unavailable (e.g. step down to standalone). The
      // aborted transaction rolled back cleanly, so retrying without a
      // session is safe. UnknownTransactionCommitResult is deliberately
      // excluded — the commit outcome is uncertain and must surface.
      txSupported = false;
      console.warn('Transaction rejected at runtime; retrying without session:', (err as Error).message);
      return fn();
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
