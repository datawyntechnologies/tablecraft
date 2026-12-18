import { SaasScheduledJobModel } from './models.js';
import { ambientSession } from './tx.js';
import { expireOverdueSubscriptions, processDemoExpiryReminders, processRenewalReminders } from './saas.js';
import { evaluateAllUpgradeSuggestions } from './saas-upgrade.js';
import { expireOverdueQuotations } from './saas-quotations.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Single maintenance job key — all SaaS scheduled work runs under this lock. */
export const SAAS_MAINTENANCE_JOB = 'saas-maintenance';
/** A lock older than this is considered abandoned (crashed invocation) and may be retaken. */
const LOCK_STALE_MS = 10 * 60_000;

export interface SaasJobRunResult {
  skipped?: boolean;
  reason?: string;
  expiredSubscriptions?: number;
  demoReminders?: { scanned: number; queued: number };
  upgradeSuggestions?: { vendors: number; created: number; updated: number; expired: number };
  expiredQuotations?: number;
}

/**
 * Acquire the persistent job lock. Atomic conditional upsert:
 * - succeeds when no doc exists, the lock is free, or the lock is stale;
 * - fails (duplicate key or no match) when another live invocation holds it.
 */
async function acquireJobLock(jobKey: string, lockedBy: string): Promise<boolean> {
  const staleBefore = new Date(Date.now() - LOCK_STALE_MS).toISOString();
  try {
    const res = await SaasScheduledJobModel.updateOne(
      {
        jobKey,
        $or: [{ lockedAt: { $exists: false } }, { lockedAt: null }, { lockedAt: { $lt: staleBefore } }],
      },
      {
        $set: {
          lockedAt: nowIso(),
          lockedBy,
          status: 'running',
          updatedAt: nowIso(),
        },
        $setOnInsert: { _id: newId('sjob'), jobKey, createdAt: nowIso(), recentRuns: [] },
        $inc: { attempts: 1 },
      },
      { upsert: true, session: ambientSession() }
    );
    return res.matchedCount > 0 || res.upsertedCount > 0;
  } catch (err) {
    // E11000 duplicate key → another invocation won the upsert race.
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

async function finishJobRun(
  jobKey: string,
  outcome: { status: 'success' | 'failed'; error?: string; stats?: Record<string, unknown> }
): Promise<void> {
  const now = nowIso();
  await SaasScheduledJobModel.updateOne(
    { jobKey },
    {
      $set: {
        lockedAt: null,
        lockedBy: null,
        status: outcome.status,
        lastRunAt: now,
        lastFinishedAt: now,
        lastError: outcome.error || null,
        lastResult: outcome.stats || null,
        updatedAt: now,
      },
      $push: {
        recentRuns: {
          $each: [{ at: now, status: outcome.status, error: outcome.error, stats: outcome.stats }],
          $slice: -10,
        },
      },
    },
    { session: ambientSession() }
  );
}

/**
 * Run all due SaaS maintenance work exactly-once per invocation:
 *  1. queue subscription renewal reminders (7d/3d/1d/expiry) — runs BEFORE the
 *     expiry sweep so subscriptions ending today still get their expiry notice
 *  2. expire overdue trials/subscriptions/demo accounts (+ demo expiry notices)
 *  3. queue demo expiry reminders (3-day / 1-day) per admin settings
 *  4. re-evaluate plan upgrade suggestions for subscribed vendors (idempotent
 *     upserts — only creates/expires recommendation records, never subscriptions)
 *
 * Safe under concurrent invocations (Mongo lock), idempotent across repeats
 * (notification dedupeKeys + status-guarded expiry updates), and retry-safe
 * (failed runs release the lock and record the error for the next cron tick).
 */
export async function runSaasScheduledJobs(lockedBy = 'cron'): Promise<SaasJobRunResult> {
  const acquired = await acquireJobLock(SAAS_MAINTENANCE_JOB, lockedBy);
  if (!acquired) {
    return { skipped: true, reason: 'Another job invocation is already running.' };
  }
  try {
    const renewalReminders = await processRenewalReminders();
    const expiredSubscriptions = await expireOverdueSubscriptions('system:saas-jobs');
    const demoReminders = await processDemoExpiryReminders();
    // Upgrade suggestions are best-effort: a failure here must not fail the
    // whole maintenance run (expiry/reminders already committed above).
    let upgradeSuggestions;
    try {
      upgradeSuggestions = await evaluateAllUpgradeSuggestions();
    } catch {
      upgradeSuggestions = { vendors: 0, created: 0, updated: 0, expired: 0, error: 'evaluation_failed' };
    }
    const expiredQuotations = await expireOverdueQuotations();
    const stats = { renewalReminders, expiredSubscriptions, demoReminders, upgradeSuggestions, expiredQuotations };
    await finishJobRun(SAAS_MAINTENANCE_JOB, { status: 'success', stats });
    return stats;
  } catch (err) {
    const message = (err as Error).message;
    await finishJobRun(SAAS_MAINTENANCE_JOB, { status: 'failed', error: message }).catch(() => undefined);
    throw err;
  }
}

/** Read-only view of job state for admin diagnostics. */
export async function getSaasJobStatus(): Promise<AnyDoc | null> {
  const doc = await SaasScheduledJobModel.findOne({ jobKey: SAAS_MAINTENANCE_JOB }).lean();
  return (doc as AnyDoc) || null;
}
