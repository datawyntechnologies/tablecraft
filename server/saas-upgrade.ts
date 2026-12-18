import {
  FeatureUsageDailyModel,
  PlanRecommendationModel,
  SubscriptionModel,
} from './models.js';
import {
  getSaasSettings,
  getSubscriptionPlan,
  listFeatureDefinitions,
  listSubscriptionPlans,
  getVendorSubscription,
  getVendorUsageSummary,
  resolveEffectiveEntitlements,
  effectiveSubscriptionStatus,
} from './saas.js';
import { getVendorById, listVendors } from './store.js';
import type { PlanRecommendation, SubscriptionPlan, VendorSubscription } from '../src/shared/types.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

// =========================================================================
// INTELLIGENT PLAN UPGRADE SUGGESTIONS (Module 9.5)
// =========================================================================
// Evaluates a vendor's real plan limits/feature entitlements against actual
// usage and feature-usage history, then persists deduplicated
// PlanRecommendation records. Never mutates subscriptions.

const FEATURE_KEY_BY_LIMIT: Record<string, string[]> = {
  tables: ['table_management'],
  staff_users: ['staff_management'],
  menu_items: ['menu_management', 'product_management'],
  branches: ['multiple_branches'],
  restaurants: [],
};

/** Limit value a given plan grants for a limitKey (undefined = not granted). */
function planLimitFor(plan: SubscriptionPlan, limitKey: string, defs: { key: string; limitKey?: string; id: string }[]): number | 'unlimited' | undefined {
  const assign = new Map((plan.features || []).map((a) => [a.featureId, a]));
  for (const def of defs) {
    if (def.limitKey !== limitKey) continue;
    const a = assign.get(def.id);
    if (!a || a.enabled !== true) continue;
    return a.limit === undefined ? 'unlimited' : a.limit;
  }
  return undefined;
}

/** Feature keys a plan enables that the current plan does not. */
function featuresGainedBy(plan: SubscriptionPlan, currentEnabled: Set<string>, defs: { key: string; id: string }[]): { key: string; name: string }[] {
  const assign = new Map((plan.features || []).map((a) => [a.featureId, a]));
  const gained: { key: string; name: string }[] = [];
  for (const def of defs) {
    if (currentEnabled.has(def.key)) continue;
    const a = assign.get(def.id);
    if (a?.enabled === true) gained.push({ key: def.key, name: def.key.replace(/_/g, ' ') });
  }
  return gained;
}

function rankPlans(plans: SubscriptionPlan[]): SubscriptionPlan[] {
  return [...plans]
    .filter((p) => p.active && !p.archived)
    .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || (a.id < b.id ? -1 : 1));
}

/** Index of a plan in the ranked list; -1 if absent. */
function planRank(ranked: SubscriptionPlan[], planId?: string): number {
  return ranked.findIndex((p) => p.id === planId);
}

function dedupeKey(vendorId: string, currentPlanId: string | undefined, suggestedPlanId: string, triggerType: string, key: string) {
  return `${vendorId}:${currentPlanId || 'none'}:${suggestedPlanId}:${triggerType}:${key}`;
}

interface Candidate {
  suggestedPlanId: string;
  suggestedPlanName: string;
  triggerType: 'limit_threshold' | 'limit_consistent' | 'feature_locked';
  featureKey?: string;
  limitKey?: string;
  usage?: number;
  limit?: number | 'unlimited';
  percent?: number;
  message: string;
}

async function sustainedUsageDays(vendorId: string, featureKeys: string[], days: number): Promise<number> {
  if (!featureKeys.length || days <= 0) return 0;
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const rows = await FeatureUsageDailyModel.aggregate([
    { $match: { vendorId, featureKey: { $in: featureKeys }, date: { $gte: since } } },
    { $group: { _id: '$date' } },
    { $count: 'n' },
  ]);
  return rows[0]?.n || 0;
}

/** Evaluate one vendor and upsert/expire recommendations. Returns counts. */
export async function evaluateVendorUpgradeSuggestions(vendorId: string): Promise<{ created: number; updated: number; expired: number }> {
  const settings = (await getSaasSettings()).upgradeSuggestions;
  const empty = { created: 0, updated: 0, expired: 0 };
  if (!settings.enabled) return empty;

  const vendor = await getVendorById(vendorId);
  if (!vendor) return empty;

  const sub = (await getVendorSubscription(vendorId)) as VendorSubscription | undefined;
  // Only vendors with a live, non-demo plan subscription get suggestions.
  if (!sub?.planId || sub.isDemo) return empty;
  const status = effectiveSubscriptionStatus(sub);
  if (status !== 'trial' && status !== 'active') return empty;

  const [plans, defs, eff, usage] = await Promise.all([
    listSubscriptionPlans({ includeArchived: false }),
    listFeatureDefinitions(),
    resolveEffectiveEntitlements(vendor),
    getVendorUsageSummary(vendorId),
  ]);
  const ranked = rankPlans(plans);
  const currentIdx = planRank(ranked, sub.planId);
  const candidates = currentIdx >= 0 ? ranked.slice(currentIdx + 1) : [];
  if (!candidates.length) {
    // No higher plan exists — expire any stale active recommendations.
    const res = await PlanRecommendationModel.updateMany(
      { vendorId, status: 'active' },
      { $set: { status: 'expired', updatedAt: new Date().toISOString() } }
    );
    return { ...empty, expired: res.modifiedCount || 0 };
  }

  const currentPlan = await getSubscriptionPlan(sub.planId);
  const currentPlanName = currentPlan?.name || 'current plan';
  const currentEnabled = new Set(
    Object.entries(eff.features).filter(([, f]) => f?.enabled).map(([k]) => k)
  );
  const threshold = Math.max(1, Math.min(100, settings.thresholdPercent || 80));

  const found: Candidate[] = [];
  const seenKeys = new Set<string>();

  // --- Limit-based triggers ---
  if (settings.ruleLimitThreshold || settings.ruleConsistentUsage) {
    for (const [limitKey, limit] of Object.entries(eff.limits)) {
      if (typeof limit !== 'number' || limit <= 0) continue;
      const used = Number((usage as Record<string, number>)[limitKey] ?? 0);
      const pct = Math.round((used / limit) * 1000) / 10;
      if (pct < threshold) continue;

      // Sustained-usage check: distinct active days for the mapped features.
      let sustained = false;
      if (settings.ruleConsistentUsage && settings.consistentDays > 0) {
        const fks = FEATURE_KEY_BY_LIMIT[limitKey] || [];
        const days = await sustainedUsageDays(vendorId, fks, settings.consistentDays);
        sustained = days >= Math.ceil(settings.consistentDays * 0.6);
      }
      const triggerType = sustained ? 'limit_consistent' : 'limit_threshold';
      if (sustained ? !settings.ruleConsistentUsage : !settings.ruleLimitThreshold) continue;

      // Cheapest higher plan that improves this limit.
      for (const cand of candidates) {
        const candLimit = planLimitFor(cand, limitKey, defs);
        const improves = candLimit === 'unlimited' || (typeof candLimit === 'number' && candLimit > limit);
        if (!improves) continue;
        const key = `${limitKey}`;
        if (seenKeys.has(`${triggerType}:${key}`)) break;
        seenKeys.add(`${triggerType}:${key}`);
        const limitText = candLimit === 'unlimited' ? 'unlimited' : String(candLimit);
        found.push({
          suggestedPlanId: cand.id,
          suggestedPlanName: cand.name,
          triggerType,
          limitKey,
          usage: used,
          limit,
          percent: pct,
          message:
            `You're using ${used}/${limit} ${limitKey.replace(/_/g, ' ')} (${pct}%) on ${currentPlanName}. ` +
            `${cand.name} raises this to ${limitText}.`,
        });
        break; // only the cheapest improving plan per condition
      }
    }
  }

  // --- Feature-locked triggers ---
  if (settings.ruleFeatureLocked) {
    const activeDefs = defs.filter((d) => d.active !== false);
    for (const cand of candidates) {
      const gained = featuresGainedBy(cand, currentEnabled, activeDefs);
      if (!gained.length) continue;
      for (const g of gained.slice(0, 3)) {
        // One recommendation per gained feature, attributed to the cheapest plan offering it.
        const dedupeDiscriminator = g.key;
        if (seenKeys.has(`feature_locked:${dedupeDiscriminator}`)) continue;
        // Only recommend this plan if no cheaper candidate also grants the feature.
        const cheaper = candidates.slice(0, candidates.indexOf(cand));
        const alreadyCovered = cheaper.some((c) =>
          featuresGainedBy(c, currentEnabled, activeDefs).some((x) => x.key === g.key)
        );
        if (alreadyCovered) continue;
        seenKeys.add(`feature_locked:${dedupeDiscriminator}`);
        found.push({
          suggestedPlanId: cand.id,
          suggestedPlanName: cand.name,
          triggerType: 'feature_locked',
          featureKey: g.key,
          message: `"${g.name}" isn't included in ${currentPlanName}. ${cand.name} unlocks it.`,
        });
      }
    }
  }

  if (settings.customMessage.trim()) {
    for (const c of found) c.message = `${c.message} ${settings.customMessage.trim()}`;
  }

  // --- Persist: upsert active recs, expire conditions that no longer hold ---
  const now = new Date().toISOString();
  const activeKeys = new Set<string>();
  let created = 0;
  let updated = 0;
  for (const c of found) {
    const discriminator = c.triggerType === 'feature_locked' ? (c.featureKey || '') : (c.limitKey || '');
    const key = dedupeKey(vendorId, sub.planId, c.suggestedPlanId, c.triggerType, discriminator);
    activeKeys.add(key);
    const set = {
      vendorId,
      currentPlanId: sub.planId,
      suggestedPlanId: c.suggestedPlanId,
      triggerType: c.triggerType,
      featureKey: c.featureKey || null,
      limitKey: c.limitKey || null,
      usage: c.usage ?? null,
      limit: c.limit ?? null,
      percent: c.percent ?? null,
      message: c.message,
      status: 'active',
      updatedAt: now,
    };
    const existing = (await PlanRecommendationModel.findOne({ dedupeKey: key }).lean()) as AnyDoc;
    if (existing) {
      // Refresh active rows; revive expired ones when the condition returns.
      // Dismissed/accepted rows are never resurrected automatically.
      if (existing.status === 'active' || existing.status === 'expired') {
        await PlanRecommendationModel.updateOne({ _id: existing._id }, { $set: set });
        updated++;
      }
      continue;
    }
    try {
      await PlanRecommendationModel.create({ ...set, dedupeKey: key, createdAt: now });
      created++;
    } catch {
      // Unique-index race — another evaluation created it; treat as update.
    }
  }

  // Expire active recommendations whose condition no longer applies
  // (e.g. plan upgraded, usage dropped, rule disabled, plan removed).
  const stale = (await PlanRecommendationModel.find({
    vendorId,
    status: 'active',
    dedupeKey: { $nin: [...activeKeys] },
  }).lean()) as AnyDoc[];
  let expired = 0;
  for (const s of stale) {
    await PlanRecommendationModel.updateOne(
      { _id: s._id, status: 'active' },
      { $set: { status: 'expired', updatedAt: now } }
    );
    expired++;
  }
  return { created, updated, expired };
}

/** Evaluate all vendors that currently hold a non-demo subscription. */
export async function evaluateAllUpgradeSuggestions(): Promise<{ vendors: number; created: number; updated: number; expired: number }> {
  const subs = (await SubscriptionModel.find({ isDemo: { $ne: true } }).sort({ createdAt: -1 }).lean()) as AnyDoc[];
  const latestByVendor = new Map<string, { planId?: string; status: string }>();
  for (const s of subs) {
    if (!latestByVendor.has(s.vendorId)) latestByVendor.set(s.vendorId, { planId: s.planId, status: s.status });
  }
  let created = 0, updated = 0, expired = 0, vendors = 0;
  for (const [vendorId] of latestByVendor) {
    try {
      const r = await evaluateVendorUpgradeSuggestions(vendorId);
      vendors++;
      created += r.created; updated += r.updated; expired += r.expired;
    } catch {
      // Per-vendor failure must not abort the batch.
    }
  }
  return { vendors, created, updated, expired };
}

// ---- Read/admin helpers ----

export async function listPlanRecommendations(query: {
  status?: string;
  triggerType?: string;
  planId?: string;
  vendorId?: string;
  suggestedPlanId?: string;
  limit?: number;
}): Promise<(PlanRecommendation & { vendorName?: string; currentPlanName?: string; suggestedPlanName?: string })[]> {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.triggerType) filter.triggerType = query.triggerType;
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.suggestedPlanId) filter.suggestedPlanId = query.suggestedPlanId;
  if (query.planId) filter.currentPlanId = query.planId;

  const docs = (await PlanRecommendationModel.find(filter)
    .sort({ updatedAt: -1 })
    .limit(Math.min(query.limit || 200, 500))
    .lean()) as AnyDoc[];

  const [vendors, plans] = await Promise.all([listVendors(), listSubscriptionPlans({ includeArchived: true })]);
  const vendorName = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName]));
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  return docs.map((d) => ({
    ...(d as unknown as PlanRecommendation),
    id: String(d._id),
    vendorName: vendorName.get(d.vendorId),
    currentPlanName: d.currentPlanId ? planName.get(d.currentPlanId) : undefined,
    suggestedPlanName: planName.get(d.suggestedPlanId),
  }));
}

export async function updatePlanRecommendationStatus(id: string, status: PlanRecommendation['status']): Promise<PlanRecommendation | null> {
  const doc = await PlanRecommendationModel.findByIdAndUpdate(
    id,
    { $set: { status, updatedAt: new Date().toISOString() } },
    { new: true }
  ).lean();
  return doc ? ({ ...(doc as unknown as PlanRecommendation), id: String((doc as AnyDoc)._id) }) : null;
}

/** Vendor-scoped: active recommendations for one vendor only. */
export async function listVendorRecommendations(vendorId: string) {
  const docs = (await PlanRecommendationModel.find({ vendorId, status: 'active' })
    .sort({ updatedAt: -1 })
    .lean()) as AnyDoc[];
  const plans = await listSubscriptionPlans({ includeArchived: true });
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  const current = await getVendorSubscription(vendorId);
  return {
    currentPlanId: current?.planId,
    currentPlanName: current?.planId ? planName.get(current.planId) : undefined,
    recommendations: docs.map((d) => ({
      ...(d as unknown as PlanRecommendation),
      id: String(d._id),
      suggestedPlanName: planName.get(d.suggestedPlanId),
    })),
  };
}

export async function dismissVendorRecommendation(vendorId: string, id: string): Promise<boolean> {
  const res = await PlanRecommendationModel.updateOne(
    { _id: id, vendorId, status: 'active' },
    { $set: { status: 'dismissed', updatedAt: new Date().toISOString() } }
  );
  return res.modifiedCount > 0;
}
