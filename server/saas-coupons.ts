import { SaasCouponCustomerUsageModel, SaasCouponModel, SaasCouponRedemptionModel, SubscriptionModel } from './models.js';
import { ambientSession } from './tx.js';
import { getVendorSubscription, listSubscriptionPlans, recordSubscriptionHistory } from './saas.js';
import { getVendorById, listVendors } from './store.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// =========================================================================
// SAAS SUBSCRIPTION COUPONS (Module 9.7)
// Entirely separate from restaurant food/order coupons — different
// collections, validation and redemption paths.
// =========================================================================

export function normalizeCouponCode(code: string): string {
  return (code || '').trim().toUpperCase().replace(/\s+/g, '');
}

export interface SaasCoupon {
  id: string;
  code: string;
  name: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maximumDiscountPaise?: number;
  minimumAmountPaise: number;
  startsAt?: string;
  expiresAt?: string;
  totalUsageLimit?: number;
  perCustomerUsageLimit?: number;
  usageCount: number;
  applicablePlanIds: string[];
  applicableBillingIntervals: string[];
  firstSubscriptionOnly: boolean;
  isActive: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

function toCoupon(doc: AnyDoc): SaasCoupon {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest } as SaasCoupon;
}

// =========================================================================
// DISCOUNT MATH — integer paise only
// =========================================================================
//   percentage: round(eligiblePaise * discountValue / 100), capped by
//               maximumDiscountPaise when set.
//   fixed:      min(discountValue, eligiblePaise).
//   discount is always clamped to [0, eligiblePaise] → final >= 0.
// The coupon discounts the ELIGIBLE subscription amount only — it never
// touches setup fees, taxes, service charges or quotation-level discounts
// (those are computed upstream; see convertQuotation for the chosen base).

export function computeCouponDiscount(
  coupon: Pick<SaasCoupon, 'discountType' | 'discountValue' | 'maximumDiscountPaise'>,
  eligiblePaise: number
): number {
  const eligible = Math.max(0, Math.round(eligiblePaise));
  let discount = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Math.min(Math.max(0, coupon.discountValue || 0), 100);
    discount = Math.round((eligible * pct) / 100);
    if (coupon.maximumDiscountPaise !== undefined && coupon.maximumDiscountPaise !== null) {
      discount = Math.min(discount, Math.max(0, coupon.maximumDiscountPaise));
    }
  } else {
    discount = Math.min(Math.max(0, Math.round(coupon.discountValue || 0)), eligible);
  }
  return Math.max(0, Math.min(discount, eligible));
}

// =========================================================================
// VALIDATION
// =========================================================================

export interface CouponValidationResult {
  valid: boolean;
  reason?: string;
  coupon?: SaasCoupon;
  originalAmountPaise?: number;
  discountAmountPaise?: number;
  finalAmountPaise?: number;
  description?: string;
}

function describeCoupon(c: SaasCoupon): string {
  return c.discountType === 'percentage'
    ? `${c.discountValue}% off`
    : `₹${(c.discountValue / 100).toLocaleString('en-IN')} off`;
}

async function perCustomerRedemptions(couponId: string, vendorId: string): Promise<number> {
  return SaasCouponRedemptionModel.countDocuments({ couponId, vendorId, status: 'redeemed' });
}

/**
 * Atomically reserve one per-customer redemption slot. Returns false when the
 * limit is already reached. Handles the upsert race on the unique
 * {couponId, vendorId} index by retrying as a plain conditional update.
 */
async function reserveCustomerUsage(couponId: string, vendorId: string, limit: number): Promise<boolean> {
  const filter = {
    couponId,
    vendorId,
    $expr: { $lt: [{ $ifNull: ['$count', 0] }, limit] },
  };
  const update = { $inc: { count: 1 }, $set: { updatedAt: nowIso() }, $setOnInsert: { createdAt: nowIso() } };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const doc = await SaasCouponCustomerUsageModel.findOneAndUpdate(filter, update, {
        upsert: attempt === 0,
        new: true,
      }).lean();
      if (doc) return true;
    } catch {
      // $expr inside an upsert filter can be rejected by some server versions;
      // the insert path below still converges.
    }
    // No match (or upsert unsupported): the counter doc may not exist yet.
    // Insert it directly; a duplicate key means it exists — loop and retry
    // the conditional update, which will succeed or report the limit.
    try {
      await SaasCouponCustomerUsageModel.create({
        _id: newId('cpncu'),
        couponId,
        vendorId,
        count: 1,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
      return true;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
    }
  }
  return false;
}

async function vendorHasPriorSubscription(vendorId: string): Promise<boolean> {
  // "First subscription only" = vendor has no non-demo subscription besides
  // the one being created right now. Checked before assignment.
  const subs = await SubscriptionModel.find({ vendorId }).select({ isDemo: 1 }).lean();
  return (subs as AnyDoc[]).some((s) => s.isDemo !== true);
}

/**
 * Validate a coupon for a prospective redemption. Read-only — does NOT
 * reserve usage. redeemCoupon() re-validates atomically at commit time.
 */
export async function validateCoupon(opts: {
  code: string;
  vendorId?: string;
  planId?: string;
  billingInterval?: string;
  amountPaise: number;
}): Promise<CouponValidationResult> {
  const code = normalizeCouponCode(opts.code);
  if (!code) return { valid: false, reason: 'Coupon code is required.' };
  const coupon = (await SaasCouponModel.findOne({ code }).lean()) as AnyDoc;
  if (!coupon) return { valid: false, reason: 'Coupon not found.' };
  const c = toCoupon(coupon);

  if (!c.isActive) return { valid: false, reason: 'This coupon is inactive.', coupon: c };
  const now = Date.now();
  if (c.startsAt && Date.parse(c.startsAt) > now) return { valid: false, reason: 'This coupon is not yet active.', coupon: c };
  if (c.expiresAt && Date.parse(c.expiresAt) < now) return { valid: false, reason: 'This coupon has expired.', coupon: c };
  if (c.totalUsageLimit !== undefined && c.totalUsageLimit !== null && c.usageCount >= c.totalUsageLimit) {
    return { valid: false, reason: 'This coupon has reached its usage limit.', coupon: c };
  }
  const eligible = Math.max(0, Math.round(opts.amountPaise));
  if (eligible < (c.minimumAmountPaise || 0)) {
    return { valid: false, reason: `Minimum order amount ₹${((c.minimumAmountPaise || 0) / 100).toLocaleString('en-IN')} required.`, coupon: c };
  }
  if (opts.planId && c.applicablePlanIds?.length && !c.applicablePlanIds.includes(opts.planId)) {
    return { valid: false, reason: 'This coupon is not valid for the selected plan.', coupon: c };
  }
  if (opts.billingInterval && c.applicableBillingIntervals?.length && !c.applicableBillingIntervals.includes(opts.billingInterval)) {
    return { valid: false, reason: `This coupon is not valid for ${opts.billingInterval} billing.`, coupon: c };
  }
  if (opts.vendorId) {
    if (c.perCustomerUsageLimit !== undefined && c.perCustomerUsageLimit !== null) {
      const used = await perCustomerRedemptions(c.id, opts.vendorId);
      if (used >= c.perCustomerUsageLimit) {
        return { valid: false, reason: 'You have already used this coupon the maximum number of times.', coupon: c };
      }
    }
    if (c.firstSubscriptionOnly && (await vendorHasPriorSubscription(opts.vendorId))) {
      return { valid: false, reason: 'This coupon is valid for first-time subscriptions only.', coupon: c };
    }
  }

  const discount = computeCouponDiscount(c, eligible);
  return {
    valid: true,
    coupon: c,
    originalAmountPaise: eligible,
    discountAmountPaise: discount,
    finalAmountPaise: eligible - discount,
    description: describeCoupon(c),
  };
}

// =========================================================================
// REDEMPTION — atomic reserve/commit with rollback
// =========================================================================
// No multi-doc transactions on this deployment, so:
//   1. conditional findOneAndUpdate increments usageCount ONLY when all
//      atomic guards pass (active, dates, total limit) — race-safe;
//   2. insert redemption (unique subscriptionId blocks duplicates);
//   3. on insert failure, decrement usageCount (rollback).
// Per-customer/first-subscription checks happen in validateCoupon before
// this; the atomic step re-checks date/active/total-limit.

export async function redeemCoupon(opts: {
  code: string;
  vendorId: string;
  subscriptionId: string;
  quotationId?: string;
  originalAmountPaise: number;
}): Promise<{ redemptionId?: string; discountAmountPaise?: number; finalAmountPaise?: number; error?: string }> {
  const code = normalizeCouponCode(opts.code);
  const now = nowIso();

  // Atomic reservation: only succeeds when coupon is currently redeemable.
  // Field-to-field comparison (usageCount < totalUsageLimit) requires $expr.
  const reserved = await SaasCouponModel.findOneAndUpdate(
    {
      code,
      isActive: true,
      $expr: {
        $and: [
          // $ifNull covers both null and missing fields.
          { $lte: [{ $ifNull: ['$startsAt', '1970-01-01T00:00:00.000Z'] }, now] },
          { $gte: [{ $ifNull: ['$expiresAt', '9999-12-31T23:59:59.999Z'] }, now] },
          {
            $or: [
              { $eq: [{ $ifNull: ['$totalUsageLimit', null] }, null] },
              { $lt: ['$usageCount', '$totalUsageLimit'] },
            ],
          },
        ],
      },
    },
    { $inc: { usageCount: 1 }, $set: { updatedAt: now } },
    { new: true }
  ).lean();
  if (!reserved) {
    // Distinguish "not found/inactive/expired/exhausted" for the caller.
    const probe = (await SaasCouponModel.findOne({ code }).lean()) as AnyDoc;
    if (!probe) return { error: 'Coupon not found.' };
    if (!probe.isActive) return { error: 'Coupon is inactive.' };
    if (probe.expiresAt && Date.parse(probe.expiresAt) < Date.now()) return { error: 'Coupon has expired.' };
    if (probe.startsAt && Date.parse(probe.startsAt) > Date.now()) return { error: 'Coupon is not yet active.' };
    return { error: 'Coupon usage limit reached.' };
  }
  const coupon = toCoupon(reserved as AnyDoc);

  // Atomically reserve per-customer usage — validateCoupon is read-only, so
  // concurrent requests could otherwise both pass it. The counter doc's
  // conditional $inc is the authoritative guard; rolled back on any failure.
  const perCustomerLimited = coupon.perCustomerUsageLimit !== undefined && coupon.perCustomerUsageLimit !== null;
  if (perCustomerLimited) {
    const reservedCustomer = await reserveCustomerUsage(coupon.id, opts.vendorId, coupon.perCustomerUsageLimit!);
    if (!reservedCustomer) {
      await SaasCouponModel.updateOne({ _id: coupon.id }, { $inc: { usageCount: -1 } }).catch(() => undefined);
      return { error: 'You have already used this coupon the maximum number of times.' };
    }
  }
  const rollbackCustomerUsage = async () => {
    if (perCustomerLimited) {
      await SaasCouponCustomerUsageModel.updateOne(
        { couponId: coupon.id, vendorId: opts.vendorId },
        { $inc: { count: -1 } }
      ).catch(() => undefined);
    }
  };

  const original = Math.max(0, Math.round(opts.originalAmountPaise));
  const discount = computeCouponDiscount(coupon, original);

  try {
    const doc = {
      _id: newId('cpnred'),
      couponId: coupon.id,
      code: coupon.code,
      vendorId: opts.vendorId,
      subscriptionId: opts.subscriptionId,
      quotationId: opts.quotationId,
      originalAmountPaise: original,
      discountAmountPaise: discount,
      finalAmountPaise: original - discount,
      status: 'redeemed',
      redeemedAt: now,
      createdAt: now,
    };
    await SaasCouponRedemptionModel.insertMany([doc], { session: ambientSession() });
    // Stamp the subscription with the coupon reference.
    await SubscriptionModel.updateOne(
      { _id: opts.subscriptionId },
      {
        $set: {
          couponId: coupon.id,
          couponCode: coupon.code,
          couponDiscountPaise: discount,
          originalAmountPaise: original,
          finalAmountPaise: original - discount,
          // The coupon-eligible amount IS the recurring charge in both call
          // paths (plan price on assign, quotation recurring on convert).
          recurringAmountPaise: Math.max(0, original - discount),
          updatedAt: now,
        },
      },
      { session: ambientSession() }
    );
    await recordSubscriptionHistory({
      vendorId: opts.vendorId,
      action: 'coupon_redeemed',
      actorId: 'system',
      notes: `Coupon ${coupon.code} applied: −₹${(discount / 100).toLocaleString('en-IN')} (manual billing)`,
    }).catch(() => undefined);
    return { redemptionId: doc._id, discountAmountPaise: discount, finalAmountPaise: original - discount };
  } catch (err) {
    // Roll back the reserved usage so failed redemptions don't consume it.
    await SaasCouponModel.updateOne({ _id: coupon.id }, { $inc: { usageCount: -1 } }).catch(() => undefined);
    await rollbackCustomerUsage();
    if ((err as { code?: number }).code === 11000) {
      return { error: 'This subscription already has a coupon applied.' };
    }
    throw err;
  }
}

// =========================================================================
// ADMIN CRUD
// =========================================================================

export interface CouponInput {
  code: string;
  name: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maximumDiscountPaise?: number;
  minimumAmountPaise?: number;
  startsAt?: string;
  expiresAt?: string;
  totalUsageLimit?: number;
  perCustomerUsageLimit?: number;
  applicablePlanIds?: string[];
  applicableBillingIntervals?: string[];
  firstSubscriptionOnly?: boolean;
  isActive?: boolean;
}

function sanitizeCoupon(input: CouponInput): CouponInput | { error: string } {
  const code = normalizeCouponCode(input.code);
  if (!code || code.length < 3 || code.length > 40 || !/^[A-Z0-9_-]+$/.test(code)) {
    return { error: 'Code must be 3-40 chars: letters, numbers, dash, underscore.' };
  }
  if (!input.name?.trim()) return { error: 'Name is required.' };
  if (input.discountType !== 'percentage' && input.discountType !== 'fixed') {
    return { error: 'discountType must be percentage or fixed.' };
  }
  const v = Number(input.discountValue);
  if (!Number.isFinite(v) || v <= 0) return { error: 'discountValue must be positive.' };
  if (input.discountType === 'percentage' && v > 100) return { error: 'Percentage discount cannot exceed 100.' };
  if (input.discountType === 'fixed' && (!Number.isInteger(v) || v < 1)) return { error: 'Fixed discount must be a positive integer (paise).' };
  const nonNeg = (n: unknown) => n === undefined || n === null || (Number.isFinite(n) && (n as number) >= 0);
  for (const [k, n] of Object.entries({
    maximumDiscountPaise: input.maximumDiscountPaise,
    minimumAmountPaise: input.minimumAmountPaise,
    totalUsageLimit: input.totalUsageLimit,
    perCustomerUsageLimit: input.perCustomerUsageLimit,
  })) {
    if (!nonNeg(n)) return { error: `${k} must be a non-negative number.` };
  }
  if (input.startsAt && Number.isNaN(Date.parse(input.startsAt))) return { error: 'startsAt must be a valid date.' };
  if (input.expiresAt && Number.isNaN(Date.parse(input.expiresAt))) return { error: 'expiresAt must be a valid date.' };
  if (input.startsAt && input.expiresAt && Date.parse(input.expiresAt) <= Date.parse(input.startsAt)) {
    return { error: 'expiresAt must be after startsAt.' };
  }
  return {
    ...input,
    code,
    name: input.name.trim(),
    description: input.description?.trim() || undefined,
    discountValue: input.discountType === 'percentage' ? Math.round(v) : Math.round(v),
    maximumDiscountPaise: input.maximumDiscountPaise !== undefined ? Math.round(input.maximumDiscountPaise) : undefined,
    minimumAmountPaise: input.minimumAmountPaise !== undefined ? Math.round(input.minimumAmountPaise) : 0,
    totalUsageLimit: input.totalUsageLimit !== undefined ? Math.floor(input.totalUsageLimit) : undefined,
    perCustomerUsageLimit: input.perCustomerUsageLimit !== undefined ? Math.floor(input.perCustomerUsageLimit) : undefined,
    applicablePlanIds: (input.applicablePlanIds || []).filter(Boolean),
    applicableBillingIntervals: (input.applicableBillingIntervals || []).filter(Boolean),
  };
}

export async function listCoupons(query: { q?: string; status?: string; limit?: number }): Promise<SaasCoupon[]> {
  const filter: AnyDoc = {};
  if (query.q?.trim()) {
    const code = normalizeCouponCode(query.q);
    filter.$or = [{ code: new RegExp(code, 'i') }, { name: new RegExp(query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
  }
  if (query.status === 'active') {
    filter.isActive = true;
    filter.$and = [
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: nowIso() } }] },
      { $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: nowIso() } }] },
    ];
  } else if (query.status === 'inactive') filter.isActive = false;
  else if (query.status === 'expired') {
    filter.$or = [{ expiresAt: { $lt: nowIso() } }, { isActive: false }];
  }
  const docs = (await SaasCouponModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(query.limit || 300, 1000))
    .lean()) as AnyDoc[];
  return docs.map(toCoupon);
}

export async function getCoupon(id: string): Promise<SaasCoupon | null> {
  const doc = (await SaasCouponModel.findById(id).lean()) as AnyDoc;
  return doc ? toCoupon(doc) : null;
}

export async function createCoupon(input: CouponInput, actorId?: string): Promise<{ coupon?: SaasCoupon; error?: string }> {
  const clean = sanitizeCoupon(input);
  if ('error' in clean) return { error: clean.error };
  const now = nowIso();
  const docData = {
    _id: newId('cpn'),
    ...clean,
    usageCount: 0,
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await SaasCouponModel.insertMany([docData], { session: ambientSession() });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { error: 'A coupon with this code already exists.' };
    throw e;
  }
  return { coupon: toCoupon(docData as AnyDoc) };
}

export async function updateCoupon(id: string, input: Partial<CouponInput>): Promise<{ coupon?: SaasCoupon; error?: string }> {
  const existing = (await SaasCouponModel.findById(id).lean()) as AnyDoc;
  if (!existing) return { error: 'Coupon not found.' };
  const merged: CouponInput = {
    code: existing.code,
    name: existing.name,
    description: existing.description,
    discountType: existing.discountType,
    discountValue: existing.discountValue,
    maximumDiscountPaise: existing.maximumDiscountPaise,
    minimumAmountPaise: existing.minimumAmountPaise,
    startsAt: existing.startsAt,
    expiresAt: existing.expiresAt,
    totalUsageLimit: existing.totalUsageLimit,
    perCustomerUsageLimit: existing.perCustomerUsageLimit,
    applicablePlanIds: existing.applicablePlanIds || [],
    applicableBillingIntervals: existing.applicableBillingIntervals || [],
    firstSubscriptionOnly: existing.firstSubscriptionOnly,
    isActive: existing.isActive,
    ...input,
  };
  const clean = sanitizeCoupon(merged);
  if ('error' in clean) return { error: clean.error };
  // Code is immutable after creation to keep redemption audit intact.
  const { code: _code, ...rest } = clean as CouponInput & { code: string };
  void _code;
  await SaasCouponModel.updateOne(
    { _id: id },
    { $set: { ...rest, updatedAt: nowIso() } },
    { session: ambientSession() }
  );
  const fresh = (await SaasCouponModel.findById(id).lean()) as AnyDoc;
  return { coupon: toCoupon(fresh) };
}

export async function setCouponActive(id: string, isActive: boolean): Promise<SaasCoupon | null> {
  await SaasCouponModel.updateOne({ _id: id }, { $set: { isActive, updatedAt: nowIso() } }, { session: ambientSession() });
  return getCoupon(id);
}

/**
 * Hard-delete a coupon. Only allowed when it has never been redeemed —
 * redemption rows are financial audit records and must be preserved, so
 * coupons with usage are deactivated instead of deleted.
 */
export async function deleteCoupon(id: string): Promise<{ deleted?: boolean; error?: string }> {
  const existing = await getCoupon(id);
  if (!existing) return { error: 'Coupon not found.' };
  const redemptions = await SaasCouponRedemptionModel.countDocuments({ couponId: id });
  if (redemptions > 0 || (existing.usageCount || 0) > 0) {
    return { error: 'This coupon has redemption history and cannot be deleted. Deactivate it instead to preserve the audit trail.' };
  }
  await SaasCouponModel.deleteOne({ _id: id }, { session: ambientSession() });
  return { deleted: true };
}

export async function listRedemptions(query: { couponId?: string; vendorId?: string; limit?: number }) {
  const filter: AnyDoc = {};
  if (query.couponId) filter.couponId = query.couponId;
  if (query.vendorId) filter.vendorId = query.vendorId;
  const docs = (await SaasCouponRedemptionModel.find(filter)
    .sort({ redeemedAt: -1 })
    .limit(Math.min(query.limit || 200, 1000))
    .lean()) as AnyDoc[];
  const [vendors, coupons, plans] = await Promise.all([
    listVendors(),
    SaasCouponModel.find({}).lean(),
    listSubscriptionPlans({ includeArchived: true }),
  ]);
  const vendorName = new Map((vendors as AnyDoc[]).map((v) => [v.id, v.settings?.restaurantName]));
  const couponName = new Map((coupons as AnyDoc[]).map((c) => [String(c._id), c.name]));
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  const subIds = docs.map((d) => d.subscriptionId);
  const subs = subIds.length
    ? ((await SubscriptionModel.find({ _id: { $in: subIds } }).lean()) as AnyDoc[])
    : [];
  const subMap = new Map(subs.map((s) => [String(s._id), s]));
  return docs.map((d) => ({
    id: String(d._id),
    ...d,
    vendorName: vendorName.get(d.vendorId),
    couponName: couponName.get(d.couponId),
    planName: (() => { const s = subMap.get(d.subscriptionId); return s?.planId ? planName.get(s.planId) : undefined; })(),
    billingInterval: subMap.get(d.subscriptionId)?.billingInterval,
  }));
}

/** Summary counts for the admin coupons tab. */
export async function couponStats() {
  const [total, active, expired, redemptions] = await Promise.all([
    SaasCouponModel.countDocuments(),
    SaasCouponModel.countDocuments({ isActive: true, $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: nowIso() } }] }),
    SaasCouponModel.countDocuments({ $or: [{ isActive: false }, { expiresAt: { $lt: nowIso() } }] }),
    SaasCouponRedemptionModel.countDocuments(),
  ]);
  return { total, active, expired, redemptions };
}

/** Vendor-scoped redemption history (own vendorId only). */
export async function listVendorCouponRedemptions(vendorId: string) {
  return listRedemptions({ vendorId, limit: 50 });
}
