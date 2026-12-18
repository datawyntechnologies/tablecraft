import { FeatureUsageDailyModel, SubscriptionModel, VendorModel } from './models.js';
import { ambientSession } from './tx.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const ACTION_KEY_RE = /^[a-z][a-z0-9_]{0,29}$/;

/**
 * Record one feature-usage event as a daily aggregate.
 * Fire-and-forget safe: swallows all errors so analytics can NEVER break
 * restaurant operations. Callers should use `void trackFeatureUsage(...)`.
 */
export async function trackFeatureUsage(
  vendorId: string | undefined,
  featureKey: string,
  action = 'use'
): Promise<void> {
  try {
    if (!vendorId || !featureKey) return;
    const safeAction = ACTION_KEY_RE.test(action) ? action : 'use';
    const date = nowIso().slice(0, 10); // UTC day bucket
    const now = nowIso();
    await FeatureUsageDailyModel.updateOne(
      { vendorId, featureKey, date },
      {
        $inc: { usageCount: 1, [`actions.${safeAction}`]: 1 },
        $set: { lastUsedAt: now },
        $setOnInsert: { _id: newId('fusage'), createdAt: now },
      },
      { upsert: true, session: ambientSession() }
    );
  } catch (err) {
    // Analytics must never affect restaurant operations — log and continue.
    console.warn('feature usage tracking failed:', (err as Error).message);
  }
}

export interface UsageSummaryQuery {
  from?: string; // YYYY-MM-DD inclusive
  to?: string;   // YYYY-MM-DD inclusive
  planId?: string;
  vendorId?: string;
  featureKey?: string;
}

function buildUsageMatch(q: UsageSummaryQuery): AnyDoc {
  const match: AnyDoc = {};
  if (q.from || q.to) {
    match.date = {};
    if (q.from) match.date.$gte = q.from;
    if (q.to) match.date.$lte = q.to;
  }
  if (q.vendorId) match.vendorId = q.vendorId;
  if (q.featureKey) match.featureKey = q.featureKey;
  return match;
}

/** Resolve planId filter → vendorIds whose LATEST subscription is on that plan. */
async function planVendorFilter(planId?: string): Promise<string[] | null> {
  if (!planId) return null;
  const subs = await SubscriptionModel.find({}).select('vendorId planId createdAt').sort({ createdAt: 1 }).lean();
  const latest = new Map<string, string | undefined>();
  for (const s of subs) latest.set(String((s as AnyDoc).vendorId), (s as AnyDoc).planId);
  return [...latest.entries()].filter(([, p]) => p === planId).map(([v]) => v);
}

export interface UsageSummary {
  totals: { usageCount: number; activeVendors: number; activeFeatures: number };
  byFeature: Array<{ featureKey: string; usageCount: number; activeVendors: number; lastUsedAt?: string }>;
  byVendor: Array<{ vendorId: string; vendorName?: string; vendorSlug?: string; usageCount: number; lastUsedAt?: string }>;
  byPlan: Array<{ planId: string; usageCount: number; activeVendors: number }>;
  trend: Array<{ date: string; usageCount: number }>;
}

export async function getUsageSummary(q: UsageSummaryQuery): Promise<UsageSummary> {
  const planVendors = await planVendorFilter(q.planId);
  if (planVendors && planVendors.length === 0) {
    return { totals: { usageCount: 0, activeVendors: 0, activeFeatures: 0 }, byFeature: [], byVendor: [], byPlan: [], trend: [] };
  }
  const match = buildUsageMatch(q);
  if (planVendors) {
    match.vendorId = q.vendorId
      ? (planVendors.includes(q.vendorId) ? q.vendorId : '__no_plan_match__')
      : { $in: planVendors };
  }

  const coll = FeatureUsageDailyModel.collection;
  const [byFeature, byVendorRaw, byDate, activeVendorsAgg] = await Promise.all([
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$featureKey', usageCount: { $sum: '$usageCount' }, activeVendors: { $addToSet: '$vendorId' }, lastUsedAt: { $max: '$lastUsedAt' } } },
      { $project: { featureKey: '$_id', usageCount: 1, activeVendors: { $size: '$activeVendors' }, lastUsedAt: 1, _id: 0 } },
      { $sort: { usageCount: -1 } },
    ]).toArray(),
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$vendorId', usageCount: { $sum: '$usageCount' }, lastUsedAt: { $max: '$lastUsedAt' } } },
      { $sort: { usageCount: -1 } },
      { $limit: 200 },
    ]).toArray(),
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$date', usageCount: { $sum: '$usageCount' } } },
      { $sort: { _id: 1 } },
      { $project: { date: '$_id', usageCount: 1, _id: 0 } },
    ]).toArray(),
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$vendorId' } },
    ]).toArray(),
  ]);

  // Enrich vendors with names; plan breakdown joins subscriptions.
  const vendorIds = byVendorRaw.map((r) => String(r._id));
  const [vendors, allSubs] = await Promise.all([
    vendorIds.length ? VendorModel.find({ _id: { $in: vendorIds } }).select({ _id: 1, slug: 1, 'settings.restaurantName': 1 }).lean() : Promise.resolve([]),
    SubscriptionModel.find({}).select('vendorId planId createdAt').sort({ createdAt: 1 }).lean(),
  ]);
  const vendorMap = new Map(vendors.map((v) => [String((v as AnyDoc)._id), v as AnyDoc]));
  // Latest subscription per vendor wins (sorted ascending → last write wins).
  const planByVendor = new Map<string, string | undefined>();
  for (const s of allSubs) planByVendor.set(String((s as AnyDoc).vendorId), (s as AnyDoc).planId);

  const byVendor = byVendorRaw.map((r) => {
    const v = vendorMap.get(String(r._id));
    return {
      vendorId: String(r._id),
      vendorName: v?.settings?.restaurantName,
      vendorSlug: v?.slug,
      usageCount: Number(r.usageCount) || 0,
      lastUsedAt: r.lastUsedAt,
    };
  });

  // Plan-wise aggregation over the same matched usage rows.
  const planCounts = new Map<string, { usageCount: number; vendors: Set<string> }>();
  {
    const rows = await coll.aggregate([
      { $match: match },
      { $group: { _id: { v: '$vendorId' }, usageCount: { $sum: '$usageCount' } } },
    ]).toArray();
    for (const r of rows) {
      const planId = planByVendor.get(String(r._id.v)) || 'none';
      const cur = planCounts.get(planId) || { usageCount: 0, vendors: new Set<string>() };
      cur.usageCount += Number(r.usageCount) || 0;
      cur.vendors.add(String(r._id.v));
      planCounts.set(planId, cur);
    }
  }
  const byPlan = [...planCounts.entries()].map(([planId, v]) => ({ planId, usageCount: v.usageCount, activeVendors: v.vendors.size }));

  const totalUsage = byFeature.reduce((a, f) => a + f.usageCount, 0);
  return {
    totals: {
      usageCount: totalUsage,
      activeVendors: activeVendorsAgg.length,
      activeFeatures: byFeature.length,
    },
    byFeature: byFeature.map((f) => ({
      featureKey: String(f.featureKey),
      usageCount: Number(f.usageCount) || 0,
      activeVendors: Number(f.activeVendors) || 0,
      lastUsedAt: f.lastUsedAt,
    })),
    byVendor,
    byPlan: byPlan.sort((a, b) => b.usageCount - a.usageCount),
    trend: byDate.map((d) => ({ date: String(d.date), usageCount: Number(d.usageCount) || 0 })),
  };
}

export interface VendorUsageDetail {
  vendorId: string;
  features: Array<{ featureKey: string; usageCount: number; actions: Record<string, number>; lastUsedAt?: string }>;
  trend: Array<{ date: string; usageCount: number }>;
  totals: { usageCount: number; activeFeatures: number };
}

export async function getVendorUsageDetail(vendorId: string, q: { from?: string; to?: string }): Promise<VendorUsageDetail> {
  const match: AnyDoc = { vendorId };
  if (q.from || q.to) {
    match.date = {};
    if (q.from) match.date.$gte = q.from;
    if (q.to) match.date.$lte = q.to;
  }
  const coll = FeatureUsageDailyModel.collection;
  const [featureRows, actionRows, trend] = await Promise.all([
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$featureKey', usageCount: { $sum: '$usageCount' }, lastUsedAt: { $max: '$lastUsedAt' } } },
      { $sort: { usageCount: -1 } },
    ]).toArray(),
    // Flatten the actions map ({created:n,...}) into per-action counts.
    coll.aggregate([
      { $match: match },
      { $addFields: { actionEntries: { $objectToArray: '$actions' } } },
      { $unwind: '$actionEntries' },
      { $group: { _id: { f: '$featureKey', a: '$actionEntries.k' }, count: { $sum: '$actionEntries.v' } } },
    ]).toArray(),
    coll.aggregate([
      { $match: match },
      { $group: { _id: '$date', usageCount: { $sum: '$usageCount' } } },
      { $sort: { _id: 1 } },
      { $project: { date: '$_id', usageCount: 1, _id: 0 } },
    ]).toArray(),
  ]);

  const actionsByFeature = new Map<string, Record<string, number>>();
  for (const r of actionRows) {
    const f = String(r._id.f);
    const cur = actionsByFeature.get(f) || {};
    cur[String(r._id.a)] = (cur[String(r._id.a)] || 0) + (Number(r.count) || 0);
    actionsByFeature.set(f, cur);
  }
  const featureList = featureRows.map((f) => ({
    featureKey: String(f._id),
    usageCount: Number(f.usageCount) || 0,
    actions: actionsByFeature.get(String(f._id)) || {},
    lastUsedAt: f.lastUsedAt,
  }));
  return {
    vendorId,
    features: featureList,
    trend: trend.map((d) => ({ date: String(d.date), usageCount: Number(d.usageCount) || 0 })),
    totals: {
      usageCount: featureList.reduce((a, f) => a + f.usageCount, 0),
      activeFeatures: featureList.length,
    },
  };
}
