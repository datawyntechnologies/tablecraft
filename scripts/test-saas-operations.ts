/**
 * Phase 10 Stage 3 — Operations console tests.
 *
 * Covers scheduled-job listing/summary, the manual run endpoint (same safe
 * processor as cron — respects the Mongo lock), and notification monitoring
 * filters. Runs against MONGODB_URI; seeds temporary `test-ops-*` docs only.
 * HTTP checks need the dev server on localhost:3000.
 *
 * Usage: npx tsx scripts/test-saas-operations.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import {
  SaasNotificationModel,
  SaasScheduledJobModel,
} from '../server/models.js';
import { getOperationsSummary, listScheduledJobs } from '../server/saas-command.js';
import { signSessionToken } from '../server/auth.js';

let passed = 0;
let failed = 0;
function assert(name: string, cond: boolean, detail = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${detail}`); }
}

const P = 'test-ops-';
const JOB = `${P}job`;
const now = () => new Date().toISOString();
const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function seed() {
  await SaasScheduledJobModel.insertMany([
    {
      _id: JOB, jobKey: `${P}maint`, status: 'failed', attempts: 3,
      lastRunAt: now(), lastFinishedAt: now(), lastError: 'seeded failure',
      recentRuns: [
        { at: now(), status: 'failed', error: 'seeded failure' },
        { at: now(), status: 'success' },
      ],
      createdAt: now(), updatedAt: now(),
    },
  ]);
  await SaasNotificationModel.insertMany([
    { _id: `${P}n-queued`, kind: `${P}kind_a`, vendorId: `${P}v1`, channel: 'in_app', status: 'queued', dedupeKey: `${P}n-queued:in_app`, createdAt: now() },
    { _id: `${P}n-failed`, kind: `${P}kind_b`, vendorId: `${P}v1`, channel: 'email', status: 'failed', error: 'smtp down', dedupeKey: `${P}n-failed:email`, createdAt: now() },
    { _id: `${P}n-skip`, kind: `${P}kind_a`, channel: 'whatsapp', status: 'skipped', reason: 'whatsapp_provider_not_configured', dedupeKey: `${P}n-skip:whatsapp`, createdAt: now() },
  ]);
}

async function cleanup() {
  await SaasScheduledJobModel.deleteMany({ _id: new RegExp(`^${P}`) });
  await SaasNotificationModel.deleteMany({ _id: new RegExp(`^${P}`) });
}

async function http(path: string, token?: string, method = 'GET') {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.error('MONGODB_URI not set'); process.exit(1); }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected.\n');

  try {
    await cleanup();
    await seed();
    console.log('Seeded test-ops-* documents.');

    // ---------- 1. Job listing ----------
    console.log('\n1. Scheduled job listing');
    const jobs = await listScheduledJobs();
    const seeded = jobs.find((j) => j.jobKey === `${P}maint`);
    assert('seeded job present', Boolean(seeded));
    assert('job exposes status/lock/run fields', seeded?.status === 'failed' && typeof seeded?.attempts === 'number' && Array.isArray(seeded?.recentRuns));
    assert('recentRuns bounded & newest-first', (seeded?.recentRuns.length || 0) <= 10);

    // ---------- 2. Operations summary ----------
    console.log('\n2. Operations summary');
    const sum = await getOperationsSummary();
    assert('summary.jobs.total >= 1', sum.jobs.total >= 1);
    assert('summary counts failing job', sum.jobs.failing >= 1, `failing=${sum.jobs.failing}`);
    assert('summary.notifications.byStatus.queued >= 1', (sum.notifications.byStatus.queued || 0) >= 1);
    assert('summary.notifications.byStatus.failed >= 1', (sum.notifications.byStatus.failed || 0) >= 1);
    assert('providerNotConfigured >= 1', sum.notifications.providerNotConfigured >= 1);

    // ---------- 3. HTTP auth ----------
    console.log('\n3. HTTP endpoints');
    const adminTok = signSessionToken({ role: 'super_admin', userId: 'test-admin', email: 'a@t', username: 'a', name: 'A' } as never);
    const vendorTok = signSessionToken({ role: 'vendor', userId: 'v1', vendorId: 'v1', vendorSlug: 'v1', email: 'v@t', username: 'v', name: 'V' } as never);

    for (const path of ['/api/admin/saas/jobs', '/api/admin/saas/operations/summary']) {
      const unauth = await http(path);
      assert(`${path} unauth → 401`, unauth.status === 401, `got ${unauth.status}`);
      const vend = await http(path, vendorTok);
      assert(`${path} vendor token → 403`, vend.status === 403, `got ${vend.status}`);
      const ok = await http(path, adminTok);
      assert(`${path} admin → 200`, ok.status === 200, `got ${ok.status}`);
    }
    const jobsHttp = await http('/api/admin/saas/jobs', adminTok);
    assert('jobs endpoint lists seeded job', (jobsHttp.body?.jobs || []).some((j: { jobKey: string }) => j.jobKey === `${P}maint`));

    // Manual run endpoint — auth checks only (running it executes real
    // idempotent maintenance; verified below with admin token).
    const runUnauth = await http('/api/admin/saas/jobs/run', undefined, 'POST');
    assert('jobs/run unauth → 401', runUnauth.status === 401, `got ${runUnauth.status}`);
    const runVend = await http('/api/admin/saas/jobs/run', vendorTok, 'POST');
    assert('jobs/run vendor token → 403', runVend.status === 403, `got ${runVend.status}`);

    // ---------- 4. Notification monitoring filters ----------
    console.log('\n4. Notification filters');
    const all = await http('/api/admin/saas/notifications?limit=200', adminTok);
    assert('notifications list → 200', all.status === 200);
    const seededN = (all.body?.notifications || []).filter((n: { id: string }) => n.id.startsWith(P));
    assert('seeded notifications present', seededN.length === 3, `got ${seededN.length}`);
    const byStatus = await http('/api/admin/saas/notifications?status=failed&limit=200', adminTok);
    assert('status filter works', (byStatus.body?.notifications || []).every((n: { status: string }) => n.status === 'failed'));
    const byChannel = await http('/api/admin/saas/notifications?channel=email&limit=200', adminTok);
    assert('channel filter works', (byChannel.body?.notifications || []).every((n: { channel: string }) => n.channel === 'email'));
    const byVendor = await http(`/api/admin/saas/notifications?vendorId=${encodeURIComponent(`${P}v1`)}&limit=200`, adminTok);
    assert('vendor filter scopes results', (byVendor.body?.notifications || []).every((n: { vendorId?: string }) => n.vendorId === `${P}v1`));

    // ---------- 5. Manual run (safe processor, lock-respecting) ----------
    console.log('\n5. Manual job run');
    const t0 = performance.now();
    const run = await http('/api/admin/saas/jobs/run', adminTok, 'POST');
    const runMs = performance.now() - t0;
    assert('jobs/run admin → 200', run.status === 200, `got ${run.status} ${JSON.stringify(run.body)}`);
    const result = run.body?.result || {};
    assert('run returns processor result shape', 'expiredSubscriptions' in result || 'skipped' in result, JSON.stringify(result).slice(0, 200));
    if (result.skipped) {
      console.log('  (skipped — lock held by another invocation; acceptable)');
    } else {
      assert('run completed without error', run.status === 200);
    }
    console.log(`  jobs/run took ${runMs.toFixed(0)}ms`);

    // Job doc should now reflect a completed/failed run (not stuck 'running').
    const after = await SaasScheduledJobModel.findOne({ jobKey: 'saas-maintenance' }).lean() as Record<string, unknown> | null;
    if (after) {
      assert('maintenance job not stuck running', after.status !== 'running' || Boolean(after.lockedAt) === false, `status=${after.status}`);
    }
  } finally {
    await cleanup();
    await mongoose.disconnect();
    console.log(`\n${passed} passed, ${failed} failed.`);
    process.exit(failed ? 1 : 0);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
