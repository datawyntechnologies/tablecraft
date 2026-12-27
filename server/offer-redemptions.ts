import crypto from 'crypto';
import type {
  CustomerOfferHistoryItem,
  OfferPopupConfig,
  OfferRedemption,
  OfferRedemptionStats,
  OfferScope,
  PublicOffer,
  PublicOfferState,
  PublicOfferStatus,
  PublicOfferValidation,
  SpecialOffer,
  Vendor,
} from '../src/shared/types.js';
import { ambientSession } from './tx.js';
import { CustomerModel, OfferClaimModel, OfferRedemptionModel, OfferUsageCounterModel, PaymentIntentModel } from './models.js';
import { getPlatformSettings } from './store.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// Identity hashes must be stable across restarts AND secret in production —
// a leaked fallback would let anyone recompute customer identity keys.
const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const configuredSecret = process.env.SESSION_SECRET?.trim();
if (isProduction && (!configuredSecret || configuredSecret.length < 16)) {
  throw new Error(
    'SESSION_SECRET (>=16 chars) is required in production — offer identity hashing must not use a fallback.'
  );
}
const IDENTITY_SECRET =
  configuredSecret && configuredSecret.length >= 16
    ? configuredSecret
    : 'tablecraft-offer-identity-dev-only';

// =========================================================================
// CUSTOMER IDENTITY
// =========================================================================
// Customers are anonymous at checkout — identity is built from whatever the
// guest provides (name / phone / email) plus the CRM customer record when one
// can be matched. Phone and email are the strong identifiers; name is only a
// fallback when nothing stronger exists (it never merges accounts on its own
// when phone/email are present).

/** Normalize a phone number to its last 10 digits (strips country code, spaces, hyphens). */
export function normalizePhoneKey(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) return undefined;
  // Indian numbers: 10-digit subscriber or 11/12-digit with leading 0/91.
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

export function normalizeEmailKey(raw?: string): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : undefined;
}

/** SHA-256 hash — identity keys are stored hashed, never as raw PII. */
function hashIdentity(kind: string, value: string): string {
  return crypto
    .createHmac('sha256', IDENTITY_SECRET)
    .update(`${kind}:${value}`)
    .digest('hex')
    .slice(0, 32);
}

export interface CustomerIdentityInput {
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerId?: string;
  /** Server-resolved persistent customer session id (never client-supplied). */
  customerSessionId?: string;
}

export interface CustomerIdentity {
  /** Hashed identity keys used for grouping redemptions. */
  keys: string[];
  /** Matched CRM customer id, when resolvable. */
  customerId?: string;
  customerName?: string;
  /** Masked display forms stored on redemption/claim docs (no raw PII). */
  maskedPhone?: string;
  maskedEmail?: string;
}

/**
 * Build the dedupe identity for a guest from customer-history matching.
 * Phone and email are MATCHING identifiers (not proof of ownership): the
 * normalized values the customer submits at checkout are hashed into
 * identity keys so a returning customer presenting the same contact details
 * resolves to the same redemption history — across browsers and sessions.
 * Priority: CRM customer id → normalized phone → normalized email →
 * persistent session id. Customer NAME is never an identity key.
 */
export function buildCustomerIdentity(input: CustomerIdentityInput): CustomerIdentity {
  const keys: string[] = [];
  const phone = normalizePhoneKey(input.customerPhone);
  const email = normalizeEmailKey(input.customerEmail);

  if (input.customerId) keys.push(hashIdentity('cust', input.customerId));
  if (phone) keys.push(hashIdentity('ph', phone));
  if (email) keys.push(hashIdentity('em', email));
  // Persistent session is a supplemental identifier: it survives new carts and
  // reinforces identity, but never replaces the contact-detail keys.
  if (input.customerSessionId) keys.push(hashIdentity('sess', input.customerSessionId));

  return {
    keys,
    customerId: input.customerId,
    customerName: input.customerName?.trim().slice(0, 120) || undefined,
    maskedPhone: maskPhone(input.customerPhone),
    maskedEmail: maskEmail(input.customerEmail),
  };
}

/** Masked display forms for admin/vendor redemption history (no raw PII stored). */
export function maskPhone(raw?: string): string | undefined {
  const p = normalizePhoneKey(raw);
  return p ? `******${p.slice(-4)}` : undefined;
}
export function maskEmail(raw?: string): string | undefined {
  const e = normalizeEmailKey(raw);
  if (!e) return undefined;
  const [u, d] = e.split('@');
  return `${u.slice(0, 1)}***@${d}`;
}

/**
 * Find the CRM customer id for offer-identity purposes. Phone is the primary
 * matcher, email secondary — when both are supplied and match DIFFERENT
 * profiles the phone match wins and profiles are never merged (the returned
 * id is read-only linkage; conflicting matches simply don't link).
 * Name is never used for matching.
 */
export async function resolveCustomerId(vendorId: string, input: CustomerIdentityInput): Promise<string | undefined> {
  const phone = normalizePhoneKey(input.customerPhone);
  const email = normalizeEmailKey(input.customerEmail);
  const sess = { session: ambientSession(), lean: true } as const;

  if (phone) {
    const byPhone = await CustomerModel.findOne({ vendorId, phone: input.customerPhone!.trim() }, null, sess).lean();
    if (byPhone) return String((byPhone as AnyDoc)._id);
    // Phone may be stored with different formatting — normalized suffix match.
    const digits = phone;
    const candidates = await CustomerModel.find({ vendorId, phone: { $exists: true, $ne: null } }, { phone: 1 }, sess).lean();
    const hit = (candidates as AnyDoc[]).find((c) => normalizePhoneKey(c.phone) === digits);
    if (hit) return String(hit._id);
  }
  if (email) {
    const esc = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byEmail = await CustomerModel.findOne({ vendorId, email: new RegExp(`^${esc}$`, 'i') }, null, sess).lean();
    if (byEmail) return String((byEmail as AnyDoc)._id);
  }
  return undefined;
}

// =========================================================================
// OFFER RESOLUTION — vendor offers + popups + platform offers
// =========================================================================
export interface ResolvedOffer {
  offerKey: string;
  scope: OfferScope;
  vendorId?: string;
  offerId: string;
  code: string;
  title: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrder: number;
  active: boolean;
  perCustomerLimit?: number;
  totalLimit?: number;
  maxDiscount?: number;
  maxClaims?: number;
  description?: string;
  startsAt?: string;
  expiresAt?: string;
}

function offerKeyFor(scope: OfferScope, vendorId: string | undefined, offerId: string): string {
  return `${scope}:${vendorId || 'platform'}:${offerId}`;
}

function fromSpecialOffer(
  o: SpecialOffer,
  scope: OfferScope,
  vendorId?: string
): ResolvedOffer {
  return {
    offerKey: offerKeyFor(scope, vendorId, o.id || o.code),
    scope,
    vendorId,
    offerId: o.id || o.code,
    code: (o.code || '').trim().toUpperCase(),
    title: o.title,
    discountType: o.discountType,
    discountValue: o.discountValue,
    minOrder: o.minOrder || 0,
    active: o.active !== false,
    perCustomerLimit: o.perCustomerLimit,
    totalLimit: o.totalLimit,
    maxDiscount: o.maxDiscount,
    maxClaims: o.maxClaims,
    description: o.subtitle || undefined,
    startsAt: o.startsAt,
    expiresAt: o.expiresAt,
  };
}

function fromPopup(
  p: OfferPopupConfig | undefined,
  scope: OfferScope,
  vendorId?: string
): ResolvedOffer | null {
  if (!p?.enabled || !p.code?.trim()) return null;
  return {
    offerKey: offerKeyFor(scope, vendorId, 'popup'),
    scope,
    vendorId,
    offerId: 'popup',
    code: p.code.trim().toUpperCase(),
    title: p.title || 'Special Offer',
    discountType: p.discountType,
    discountValue: p.discountValue,
    minOrder: p.minOrder || 0,
    active: true,
    perCustomerLimit: p.perCustomerLimit,
    totalLimit: p.totalLimit,
    maxDiscount: p.maxDiscount,
    maxClaims: p.maxClaims,
    description: p.description || undefined,
    startsAt: p.startsAt,
    expiresAt: p.expiresAt,
  };
}

/**
 * All redeemable offers visible at a vendor's checkout, in priority order:
 * vendor special offers → vendor popup → platform special offers → platform popup.
 * Vendor-scoped codes win over platform codes on collision.
 */
export async function resolveCheckoutOfferPool(vendor: Vendor): Promise<ResolvedOffer[]> {
  const pool: ResolvedOffer[] = [];
  const seen = new Set<string>();
  const push = (o: ResolvedOffer | null) => {
    if (!o || !o.code) return;
    const k = o.code.toUpperCase();
    if (seen.has(k)) return;
    seen.add(k);
    pool.push(o);
  };

  for (const o of vendor.settings.specialOffers || []) push(fromSpecialOffer(o, 'vendor', vendor.id));
  push(fromPopup(vendor.settings.offerPopup, 'popup', vendor.id));

  const platform = await getPlatformSettings();
  for (const o of platform.specialOffers || []) push(fromSpecialOffer(o, 'platform'));
  push(fromPopup(platform.offerPopup, 'popup'));

  return pool;
}

export function findOfferByCode(pool: ResolvedOffer[], code: string): ResolvedOffer | undefined {
  const c = (code || '').trim().toUpperCase();
  if (!c) return undefined;
  return pool.find((o) => o.code.toUpperCase() === c);
}

function isWithinValidity(o: ResolvedOffer, now = Date.now()): { ok: boolean; reason?: string } {
  if (!o.active) return { ok: false, reason: 'This offer is no longer active.' };
  if (o.startsAt && Date.parse(o.startsAt) > now) return { ok: false, reason: 'This offer is not active yet.' };
  if (o.expiresAt && Date.parse(o.expiresAt) < now) return { ok: false, reason: 'This offer has expired.' };
  return { ok: true };
}

export function computeOfferDiscount(o: ResolvedOffer, subtotal: number): number {
  const base = Math.max(0, subtotal);
  let discount: number;
  if (o.discountType === 'percent') {
    discount = Number(((base * Math.min(Math.max(0, o.discountValue), 100)) / 100).toFixed(2));
  } else {
    discount = Math.min(base, Math.max(0, o.discountValue));
  }
  // Optional vendor-configured ceiling (e.g. "20% off, max ₹100").
  if (o.maxDiscount !== undefined && o.maxDiscount !== null && o.maxDiscount > 0) {
    discount = Math.min(discount, o.maxDiscount);
  }
  return discount;
}

// =========================================================================
// USAGE COUNTING (read path — union across all identity keys)
// =========================================================================
const TOTAL_COUNTER_KEY = '*';

async function countRedeemedForKeys(offerKey: string, identityKeys: string[]): Promise<number> {
  if (!identityKeys.length) return 0;
  return OfferRedemptionModel.countDocuments({
    offerKey,
    status: { $in: ['redeemed', 'reserved'] },
    identityKeys: { $in: identityKeys },
  });
}

async function countTotalRedeemed(offerKey: string): Promise<number> {
  return OfferRedemptionModel.countDocuments({
    offerKey,
    status: { $in: ['redeemed', 'reserved'] },
  });
}

async function counterValue(offerKey: string, identityKey: string): Promise<number> {
  const doc = (await OfferUsageCounterModel.findById(`${offerKey}|${identityKey}`).lean()) as AnyDoc | null;
  return Number(doc?.count) || 0;
}

// =========================================================================
// ATOMIC RESERVATION
// =========================================================================
// Mirrors the SaaS coupon pattern: conditional findOneAndUpdate increments a
// counter ONLY while under the limit — race-safe without multi-doc tx.
// Steps: total-limit counter → per-identity counters (every key must pass)
// → redemption insert. Any failure rolls back prior increments.

async function bumpCounter(
  offerKey: string,
  identityKey: string,
  limit: number | undefined,
  delta: 1 | -1
): Promise<boolean> {
  const id = `${offerKey}|${identityKey}`;
  const now = nowIso();
  const session = ambientSession();
  const opts = session ? { session } : {};
  if (delta === 1) {
    if (limit !== undefined && limit !== null) {
      // Conditional increment — only succeeds while count < limit.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const doc = await OfferUsageCounterModel.findOneAndUpdate(
            {
              _id: id,
              $expr: { $lt: [{ $ifNull: ['$count', 0] }, limit] },
            },
            { $inc: { count: 1 }, $set: { updatedAt: now }, $setOnInsert: { createdAt: now, offerKey, identityKey } },
            { upsert: attempt === 0, returnDocument: 'after', ...opts }
          ).lean();
          if (doc) return true;
        } catch {
          // retry below
        }
        try {
          await OfferUsageCounterModel.insertMany(
            [
              {
                _id: id,
                offerKey,
                identityKey,
                count: 1,
                createdAt: now,
                updatedAt: now,
              },
            ],
            opts
          );
          return true;
        } catch (e) {
          if ((e as { code?: number }).code !== 11000) throw e;
        }
      }
      return false;
    }
    await OfferUsageCounterModel.findOneAndUpdate(
      { _id: id },
      {
        $inc: { count: 1 },
        $set: { offerKey, identityKey, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, ...opts }
    );
    return true;
  }
  // decrement (release/void)
  await OfferUsageCounterModel.updateOne(
    { _id: id, count: { $gt: 0 } },
    { $inc: { count: -1 }, $set: { updatedAt: now } },
    opts
  );
  return true;
}

export interface ReserveRedemptionParams {
  offer: ResolvedOffer;
  vendor: Vendor;
  subtotal: number;
  discountAmount: number;
  identity: CustomerIdentity;
  /** payment intent id (gateway) or `order:${orderId}` style key for cash orders. */
  reservationKey: string;
  orderId?: string;
  status?: 'reserved' | 'redeemed';
}

export type ReserveResult =
  | { ok: true; redemptionId: string }
  | { ok: false; reason: string };

/**
 * Atomically reserve one redemption slot. Re-validates offer state at commit
 * time (active, validity window, min order, total limit, per-customer limit).
 * Returns the redemption id; caller later commits (orderId) or releases.
 */
export async function reserveOfferRedemption(params: ReserveRedemptionParams): Promise<ReserveResult> {
  const { offer, subtotal, discountAmount, identity, reservationKey } = params;

  // Idempotent: a retry with the same reservation key returns the existing doc.
  // reservationKeys are unique per checkout attempt (payment intent id or
  // order id), so a released/voided doc can never legitimately be reused.
  const existing = (await OfferRedemptionModel.findOne({ reservationKey }).lean()) as AnyDoc | null;
  if (existing) {
    if (existing.status === 'redeemed' || existing.status === 'reserved') {
      return { ok: true, redemptionId: String(existing._id) };
    }
    return { ok: false, reason: 'This redemption attempt was already closed.' };
  }

  // Re-validate offer state at commit time (settings may have changed since draft).
  const validity = isWithinValidity(offer);
  if (!validity.ok) return { ok: false, reason: validity.reason! };
  if (subtotal < (offer.minOrder || 0)) {
    return { ok: false, reason: `Offer requires a minimum order of ${offer.minOrder}.` };
  }
  // A per-customer limit cannot be enforced without ANY identity key —
  // reject rather than silently allow unlimited redemptions (abuse vector).
  if (offer.perCustomerLimit !== undefined && offer.perCustomerLimit !== null && identity.keys.length === 0) {
    return {
      ok: false,
      reason: 'Please provide your name, phone number or email to use this offer.',
    };
  }

  const bumped: string[] = [];
  const rollback = async () => {
    for (const k of bumped) {
      await bumpCounter(offer.offerKey, k, undefined, -1).catch(() => undefined);
    }
  };

  try {
    // 1. Global total limit.
    if (offer.totalLimit !== undefined && offer.totalLimit !== null) {
      const ok = await bumpCounter(offer.offerKey, TOTAL_COUNTER_KEY, offer.totalLimit, 1);
      if (!ok) {
        return { ok: false, reason: 'This offer has reached its total redemption limit.' };
      }
      bumped.push(TOTAL_COUNTER_KEY);
    }

    // 2. Per-customer limit — EVERY identity key must have a free slot so a
    //    guest cannot bypass via a second identifier on the same person.
    if (offer.perCustomerLimit !== undefined && offer.perCustomerLimit !== null && identity.keys.length) {
      for (const k of identity.keys) {
        const ok = await bumpCounter(offer.offerKey, k, offer.perCustomerLimit, 1);
        if (!ok) {
          await rollback();
          return {
            ok: false,
            reason: `You have already used this offer the maximum number of times (${offer.perCustomerLimit}).`,
          };
        }
        bumped.push(k);
      }
    }

    // 3. Insert redemption doc (unique reservationKey guards payment retries).
    const status = params.status || 'reserved';
    const doc = {
      _id: newId('ored'),
      offerKey: offer.offerKey,
      scope: offer.scope,
      // The redemption belongs to the restaurant where it was used so vendor
      // dashboards stay tenant-isolated even for platform-level offers.
      vendorId: params.vendor.id,
      offerId: offer.offerId,
      code: offer.code,
      orderId: params.orderId,
      reservationKey,
      customerId: identity.customerId,
      customerName: identity.customerName,
      maskedPhone: identity.maskedPhone,
      maskedEmail: identity.maskedEmail,
      identityKeys: identity.keys,
      discountAmount,
      status,
      redeemedAt: status === 'redeemed' ? nowIso() : undefined,
      createdAt: nowIso(),
    };
    try {
      await OfferRedemptionModel.insertMany([doc], { session: ambientSession() });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) {
        // Concurrent duplicate — fetch the winner.
        const winner = (await OfferRedemptionModel.findOne({ reservationKey }).lean()) as AnyDoc | null;
        await rollback();
        if (winner && (winner.status === 'redeemed' || winner.status === 'reserved')) {
          return { ok: true, redemptionId: String(winner._id) };
        }
        return { ok: false, reason: 'This redemption was already processed.' };
      }
      throw e;
    }
    return { ok: true, redemptionId: doc._id };
  } catch (err) {
    await rollback();
    throw err;
  }
}

/** Mark a reserved redemption as consumed by a finalized order. Idempotent. */
export async function commitOfferRedemption(params: {
  reservationKey: string;
  orderId: string;
  redeemedAt?: string;
}): Promise<void> {
  await OfferRedemptionModel.updateOne(
    { reservationKey: params.reservationKey, status: { $in: ['reserved', 'redeemed'] } },
    {
      $set: {
        status: 'redeemed',
        orderId: params.orderId,
        redeemedAt: params.redeemedAt || nowIso(),
      },
    },
    { session: ambientSession() }
  );
}

/** Release a reservation (payment failed / intent expired / checkout abandoned). */
export async function releaseOfferRedemption(reservationKey: string): Promise<void> {
  const doc = (await OfferRedemptionModel.findOne({ reservationKey }).lean()) as AnyDoc | null;
  if (!doc || (doc.status !== 'reserved' && doc.status !== 'redeemed')) return;
  // Only 'reserved' docs release counters — a 'redeemed' doc belongs to an order.
  if (doc.status !== 'reserved') return;
  const claimed = await OfferRedemptionModel.findOneAndUpdate(
    { _id: doc._id, status: 'reserved' },
    { $set: { status: 'released' } }
  );
  if (!claimed) return;
  const keys = Array.isArray(doc.identityKeys) ? doc.identityKeys : [];
  await bumpCounter(String(doc.offerKey), TOTAL_COUNTER_KEY, undefined, -1).catch(() => undefined);
  // Only decrement the total counter if the offer actually had a total limit —
  // the counter doc only exists when bumped, and decrement clamps at 0 anyway.
  for (const k of keys) {
    await bumpCounter(String(doc.offerKey), k, undefined, -1).catch(() => undefined);
  }
}

/**
 * Void the redemption(s) tied to an order (customer/vendor cancellation).
 * Frees the per-customer and total slots so the guest may reuse the offer.
 * Called inside the caller's transaction when one is active.
 */
export async function voidRedemptionsForOrder(orderId: string): Promise<number> {
  const docs = (await OfferRedemptionModel.find({
    orderId,
    status: { $in: ['redeemed', 'reserved'] },
  }).lean()) as AnyDoc[];
  let voided = 0;
  for (const doc of docs) {
    const claimed = await OfferRedemptionModel.findOneAndUpdate(
      { _id: doc._id, status: { $in: ['redeemed', 'reserved'] } },
      { $set: { status: 'voided' } },
      { session: ambientSession() }
    );
    if (!claimed) continue;
    voided += 1;
    await bumpCounter(String(doc.offerKey), TOTAL_COUNTER_KEY, undefined, -1).catch(() => undefined);
    const keys = Array.isArray(doc.identityKeys) ? doc.identityKeys : [];
    for (const k of keys) {
      await bumpCounter(String(doc.offerKey), k, undefined, -1).catch(() => undefined);
    }
  }
  return voided;
}

/**
 * Release stale 'reserved' redemptions whose payment intent expired without
 * completion. Called opportunistically when intents are pruned.
 */
export async function releaseStaleReservations(maxAgeMs = 30 * 60 * 1000): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const stale = (await OfferRedemptionModel.find({
    status: 'reserved',
    createdAt: { $lt: cutoff },
  })
    .select({ reservationKey: 1 })
    .limit(200)
    .lean()) as AnyDoc[];
  let released = 0;
  for (const d of stale) {
    const key = String(d.reservationKey || '');
    if (!key) continue;
    // Skip reservations still backed by a live payment intent.
    const intent = await PaymentIntentModel.findById(key).select({ expiresAt: 1 }).lean();
    if (intent && (intent as AnyDoc).expiresAt && (intent as AnyDoc).expiresAt.getTime() > Date.now()) continue;
    await releaseOfferRedemption(key);
    released += 1;
  }
  return released;
}

// =========================================================================
// READ-ONLY VALIDATION (preview / public status)
// =========================================================================
export async function validateOfferForCustomer(params: {
  vendor: Vendor;
  code: string;
  subtotal: number;
  identity?: CustomerIdentityInput;
}): Promise<PublicOfferValidation> {
  const { vendor, code, subtotal } = params;
  const pool = await resolveCheckoutOfferPool(vendor);
  const offer = findOfferByCode(pool, code);
  if (!offer) {
    return { valid: false, reason: 'This promo code is not valid for this restaurant.' };
  }
  const validity = isWithinValidity(offer);
  if (!validity.ok) return { valid: false, reason: validity.reason, code: offer.code, title: offer.title };
  if (subtotal < (offer.minOrder || 0)) {
    return {
      valid: false,
      reason: `Add ${Math.max(0, (offer.minOrder || 0) - subtotal).toFixed(0)} more to unlock this offer.`,
      code: offer.code,
      title: offer.title,
      minOrder: offer.minOrder,
    };
  }

  const identity = buildCustomerIdentity({
    customerName: params.identity?.customerName,
    customerPhone: params.identity?.customerPhone,
    customerEmail: params.identity?.customerEmail,
    customerId: params.identity?.customerId || (await resolveCustomerId(vendor.id, params.identity || {})),
    customerSessionId: params.identity?.customerSessionId,
  });

  // Same guard as reserveOfferRedemption — no identity keys means a
  // per-customer limit cannot be enforced, so the offer is not redeemable.
  if (
    offer.perCustomerLimit !== undefined &&
    offer.perCustomerLimit !== null &&
    identity.keys.length === 0
  ) {
    return {
      valid: false,
      reason: 'Please provide your name, phone number or email to use this offer.',
      code: offer.code,
      title: offer.title,
      perCustomerLimit: offer.perCustomerLimit,
    };
  }

  if (offer.perCustomerLimit !== undefined && offer.perCustomerLimit !== null && identity.keys.length) {
    const used = await countRedeemedForKeys(offer.offerKey, identity.keys);
    if (used >= offer.perCustomerLimit) {
      return {
        valid: false,
        reason: 'You have already used this offer the maximum number of times.',
        code: offer.code,
        title: offer.title,
        perCustomerLimit: offer.perCustomerLimit,
        customerUsed: used,
        customerRemaining: 0,
      };
    }
  }
  if (offer.totalLimit !== undefined && offer.totalLimit !== null) {
    const used = await countTotalRedeemed(offer.offerKey);
    if (used >= offer.totalLimit) {
      return {
        valid: false,
        reason: 'This offer has reached its total redemption limit.',
        code: offer.code,
        title: offer.title,
        totalLimit: offer.totalLimit,
      };
    }
  }

  const discount = computeOfferDiscount(offer, subtotal);
  return {
    valid: true,
    code: offer.code,
    title: offer.title,
    discountType: offer.discountType,
    discountValue: offer.discountValue,
    discountAmount: discount,
    minOrder: offer.minOrder,
    maxDiscount: offer.maxDiscount,
    perCustomerLimit: offer.perCustomerLimit,
    customerUsed: identity.keys.length
      ? await countRedeemedForKeys(offer.offerKey, identity.keys)
      : undefined,
    customerRemaining:
      offer.perCustomerLimit !== undefined && offer.perCustomerLimit !== null && identity.keys.length
        ? Math.max(0, offer.perCustomerLimit - (await countRedeemedForKeys(offer.offerKey, identity.keys)))
        : undefined,
  };
}

/** Per-offer usage status for every offer in the checkout pool (badge counts). */
export async function getPublicOfferStatuses(params: {
  vendor: Vendor;
  identity?: CustomerIdentityInput;
}): Promise<PublicOfferStatus[]> {
  const { vendor } = params;
  const pool = await resolveCheckoutOfferPool(vendor);
  const identity = buildCustomerIdentity({
    customerName: params.identity?.customerName,
    customerPhone: params.identity?.customerPhone,
    customerEmail: params.identity?.customerEmail,
    customerId: params.identity?.customerId || (await resolveCustomerId(vendor.id, params.identity || {})),
    customerSessionId: params.identity?.customerSessionId,
  });
  const now = Date.now();
  // Which offers has this identity already claimed (Offer Center "Claimed" tab)?
  const claimedKeys = new Set<string>();
  if (identity.keys.length && pool.length) {
    const claims = (await OfferClaimModel.find(
      { offerKey: { $in: pool.map((o) => o.offerKey) }, identityKeys: { $in: identity.keys } },
      { offerKey: 1 }
    ).lean()) as AnyDoc[];
    for (const c of claims) claimedKeys.add(String(c.offerKey));
  }
  const out: PublicOfferStatus[] = [];
  for (const o of pool) {
    const validity = isWithinValidity(o, now);
    const expired = Boolean(o.expiresAt && Date.parse(o.expiresAt) < now);
    const notStarted = Boolean(o.startsAt && Date.parse(o.startsAt) > now);
    let customerUsed = 0;
    let customerRemaining: number | undefined;
    let totalRemaining: number | undefined;
    if (identity.keys.length && o.perCustomerLimit !== undefined && o.perCustomerLimit !== null) {
      customerUsed = await countRedeemedForKeys(o.offerKey, identity.keys);
      customerRemaining = Math.max(0, o.perCustomerLimit - customerUsed);
    }
    if (o.totalLimit !== undefined && o.totalLimit !== null) {
      const totalUsed = await countTotalRedeemed(o.offerKey);
      totalRemaining = Math.max(0, o.totalLimit - totalUsed);
    }
    out.push({
      code: o.code,
      title: o.title,
      active: o.active && validity.ok,
      expired,
      notStarted,
      perCustomerLimit: o.perCustomerLimit,
      customerUsed,
      customerRemaining,
      totalLimit: o.totalLimit,
      totalRemaining,
      claimed: claimedKeys.has(o.offerKey),
    });
  }
  return out;
}

// =========================================================================
// DASHBOARD READS
// =========================================================================
export interface ListRedemptionsParams {
  vendorId?: string;
  scope?: OfferScope;
  offerKey?: string;
  /** Free-text search across code, customer name, masked phone/email, order id. */
  search?: string;
  status?: OfferRedemption['status'];
  skip?: number;
  limit?: number;
}

function redemptionFilter(params: ListRedemptionsParams): AnyDoc {
  const filter: AnyDoc = {};
  if (params.vendorId) filter.vendorId = params.vendorId;
  if (params.scope) filter.scope = params.scope;
  if (params.offerKey) filter.offerKey = params.offerKey;
  if (params.status) filter.status = params.status;
  const q = params.search?.trim();
  if (q) {
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(esc, 'i');
    filter.$or = [
      { code: rx },
      { customerName: rx },
      { maskedPhone: rx },
      { maskedEmail: rx },
      { orderId: rx },
      { offerKey: rx },
    ];
  }
  return filter;
}

export async function countOfferRedemptions(params: ListRedemptionsParams): Promise<number> {
  return OfferRedemptionModel.countDocuments(redemptionFilter(params));
}

export async function listOfferRedemptions(
  params: ListRedemptionsParams
): Promise<{ redemptions: OfferRedemption[]; total: number }> {
  const filter = redemptionFilter(params);
  const skip = Math.max(0, Math.floor(params.skip || 0));
  const limit = Math.min(Math.max(1, params.limit || 50), 500);
  const [docs, total] = await Promise.all([
    OfferRedemptionModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    OfferRedemptionModel.countDocuments(filter),
  ]);
  const redemptions = (docs as AnyDoc[]).map((d) => {
    const { _id, ...rest } = d;
    return { id: String(_id), ...rest } as OfferRedemption;
  });
  return { redemptions, total };
}

/** Aggregate claim counts per offerKey. */
export async function getOfferClaimCounts(filter: { vendorId?: string } = {}): Promise<Map<string, number>> {
  const match: AnyDoc = {};
  if (filter.vendorId) match.vendorId = filter.vendorId;
  const rows = (await OfferClaimModel.aggregate([
    { $match: match },
    { $group: { _id: '$offerKey', n: { $sum: 1 } } },
  ])) as { _id: string; n: number }[];
  const map = new Map<string, number>();
  for (const r of rows) map.set(String(r._id), r.n);
  return map;
}

/** Offer keys this identity has already claimed (for Offer Center status). */
async function claimedOfferKeysFor(identity: CustomerIdentity, offerKeys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!identity.keys.length || !offerKeys.length) return out;
  const docs = (await OfferClaimModel.find(
    { offerKey: { $in: offerKeys }, identityKeys: { $in: identity.keys } },
    { offerKey: 1 }
  ).lean()) as AnyDoc[];
  for (const d of docs) out.add(String(d.offerKey));
  return out;
}

/**
 * Deterministic "primary" identity key for claim uniqueness — prefers the
 * strongest identifiers so the same customer claiming via phone vs email vs
 * session resolves to the same claim slot where possible.
 */
function primaryIdentityKey(identity: CustomerIdentity): string | undefined {
  if (!identity.keys.length) return undefined;
  // Keys are HMAC hashes; we can't see the kind, so prefer cust > ph > em >
  // sess > nm by re-deriving order is impossible — instead we tag order at
  // build time is overkill. Use the first key: buildCustomerIdentity pushes
  // phone, email, customerId, session, name — all strong identifiers precede
  // the name fallback, and any single stable key suffices for idempotency.
  return identity.keys[0];
}

const CLAIMS_COUNTER_KEY = '__claims__';

export type ClaimResult =
  | { ok: true; alreadyClaimed: boolean }
  | { ok: false; reason: string };

/**
 * Record an offer "claim" (customer copied/saved a coupon in the Offer
 * Center). Claims never consume redemption slots — they only enforce the
 * optional maxClaims cap and power vendor claim analytics.
 */
export async function claimOffer(params: {
  vendor: Vendor;
  code: string;
  identity: CustomerIdentityInput;
}): Promise<ClaimResult> {
  const { vendor } = params;
  const identity = buildCustomerIdentity({
    ...params.identity,
    customerId:
      params.identity.customerId ||
      (await resolveCustomerId(vendor.id, params.identity).catch(() => undefined)),
  });
  const pool = await resolveCheckoutOfferPool(vendor);
  const offer = findOfferByCode(pool, params.code);
  if (!offer) return { ok: false, reason: 'This promo code is not valid for this restaurant.' };
  const validity = isWithinValidity(offer);
  if (!validity.ok) return { ok: false, reason: validity.reason! };

  const primary = primaryIdentityKey(identity);
  if (!primary) {
    return { ok: false, reason: 'Unable to identify this customer session. Please refresh and try again.' };
  }

  // Same customer (any overlapping identity key) already claimed → idempotent.
  const already = (await OfferClaimModel.findOne({
    offerKey: offer.offerKey,
    identityKeys: { $in: identity.keys },
  }).lean()) as AnyDoc | null;
  if (already) return { ok: true, alreadyClaimed: true };

  const bumped: string[] = [];
  try {
    // Optional global claims cap — atomic counter, same pattern as redemptions.
    if (offer.maxClaims !== undefined && offer.maxClaims !== null) {
      const ok = await bumpCounter(offer.offerKey, CLAIMS_COUNTER_KEY, offer.maxClaims, 1);
      if (!ok) {
        return { ok: false, reason: 'This offer has reached its claim limit.' };
      }
      bumped.push(CLAIMS_COUNTER_KEY);
    }

    const doc = {
      _id: `${offer.offerKey}|${primary}`,
      offerKey: offer.offerKey,
      scope: offer.scope,
      vendorId: vendor.id,
      offerId: offer.offerId,
      code: offer.code,
      customerId: identity.customerId,
      customerName: identity.customerName,
      maskedPhone: identity.maskedPhone,
      maskedEmail: identity.maskedEmail,
      primaryIdentityKey: primary,
      identityKeys: identity.keys,
      createdAt: nowIso(),
    };
    try {
      await OfferClaimModel.insertMany([doc], { session: ambientSession() });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) {
        // Concurrent claim with the same primary identity — treat as claimed.
        return { ok: true, alreadyClaimed: true };
      }
      throw e;
    }
    return { ok: true, alreadyClaimed: false };
  } catch (err) {
    for (const k of bumped) {
      await bumpCounter(offer.offerKey, k, undefined, -1).catch(() => undefined);
    }
    throw err;
  }
}

/**
 * Offer Center payload: every non-disabled offer in the checkout pool with
 * per-customer and global availability, claim state, and a display state.
 */
export async function getPublicOfferCenter(params: {
  vendor: Vendor;
  identity?: CustomerIdentityInput;
}): Promise<PublicOffer[]> {
  const { vendor } = params;
  const pool = await resolveCheckoutOfferPool(vendor);
  const identity = buildCustomerIdentity({
    customerName: params.identity?.customerName,
    customerPhone: params.identity?.customerPhone,
    customerEmail: params.identity?.customerEmail,
    customerId:
      params.identity?.customerId ||
      (params.identity ? await resolveCustomerId(vendor.id, params.identity) : undefined),
    customerSessionId: params.identity?.customerSessionId,
  });
  const offerKeys = pool.map((o) => o.offerKey);
  const [claimedKeys, claimCounts, redemptionCounts] = await Promise.all([
    claimedOfferKeysFor(identity, offerKeys),
    getOfferClaimCounts({ vendorId: vendor.id }),
    getOfferRedemptionCounts({ vendorId: vendor.id }),
  ]);
  const now = Date.now();
  const out: PublicOffer[] = [];
  for (const o of pool) {
    if (!o.active) continue; // vendor-disabled offers are hidden entirely
    const expired = Boolean(o.expiresAt && Date.parse(o.expiresAt) < now);
    const notStarted = Boolean(o.startsAt && Date.parse(o.startsAt) > now);
    const c = redemptionCounts.get(o.offerKey);
    const totalUsed = (c?.redeemed || 0) + (c?.reserved || 0);
    const totalRemaining =
      o.totalLimit !== undefined && o.totalLimit !== null
        ? Math.max(0, o.totalLimit - totalUsed)
        : undefined;
    let customerUsed = 0;
    let customerRemaining: number | undefined;
    if (identity.keys.length && o.perCustomerLimit !== undefined && o.perCustomerLimit !== null) {
      customerUsed = await countRedeemedForKeys(o.offerKey, identity.keys);
      customerRemaining = Math.max(0, o.perCustomerLimit - customerUsed);
    }
    const claims = claimCounts.get(o.offerKey) || 0;
    const remainingClaims =
      o.maxClaims !== undefined && o.maxClaims !== null ? Math.max(0, o.maxClaims - claims) : undefined;
    const claimed = claimedKeys.has(o.offerKey);

    let state: PublicOfferState;
    let reason: string | undefined;
    if (expired) {
      state = 'expired';
      reason = 'This offer has expired.';
    } else if (notStarted) {
      state = 'scheduled';
      reason = 'This offer is not active yet.';
    } else if (totalRemaining !== undefined && totalRemaining <= 0) {
      state = 'fully_redeemed';
      reason = 'This offer has reached its redemption limit.';
    } else if (
      o.perCustomerLimit !== undefined &&
      o.perCustomerLimit !== null &&
      customerRemaining !== undefined &&
      customerRemaining <= 0 &&
      identity.keys.length
    ) {
      state = 'used';
      reason = 'You have already used this offer.';
    } else {
      state = claimed ? 'claimed' : 'available';
    }

    out.push({
      code: o.code,
      title: o.title,
      description: o.description,
      discountType: o.discountType,
      discountValue: o.discountValue,
      minOrder: o.minOrder,
      maxDiscount: o.maxDiscount,
      perCustomerLimit: o.perCustomerLimit,
      totalLimit: o.totalLimit,
      maxClaims: o.maxClaims,
      startsAt: o.startsAt,
      expiresAt: o.expiresAt,
      totalUsed,
      totalRemaining,
      customerUsed,
      customerRemaining,
      claims: o.maxClaims !== undefined && o.maxClaims !== null ? claims : undefined,
      remainingClaims,
      claimed,
      state,
      reason,
    });
  }
  return out;
}

/** "Used Offers" history for the Offer Center — this identity's redemptions. */
export async function getCustomerOfferHistory(params: {
  vendor: Vendor;
  identity?: CustomerIdentityInput;
}): Promise<CustomerOfferHistoryItem[]> {
  const { vendor } = params;
  const identity = buildCustomerIdentity({
    customerName: params.identity?.customerName,
    customerPhone: params.identity?.customerPhone,
    customerEmail: params.identity?.customerEmail,
    customerId:
      params.identity?.customerId ||
      (params.identity ? await resolveCustomerId(vendor.id, params.identity) : undefined),
    customerSessionId: params.identity?.customerSessionId,
  });
  if (!identity.keys.length) return [];
  const pool = await resolveCheckoutOfferPool(vendor);
  const titles = new Map(pool.map((o) => [o.offerKey, o.title]));
  const docs = (await OfferRedemptionModel.find({
    vendorId: vendor.id,
    identityKeys: { $in: identity.keys },
    status: { $in: ['redeemed', 'reserved'] },
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .lean()) as AnyDoc[];
  // De-duplicate: the same redemption can match via multiple identity keys —
  // each doc appears once, but group by redemption id is inherent (one doc).
  const seen = new Set<string>();
  const out: CustomerOfferHistoryItem[] = [];
  for (const d of docs) {
    const id = String(d._id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      code: String(d.code || ''),
      title: titles.get(String(d.offerKey || '')) || undefined,
      offerKey: String(d.offerKey || ''),
      orderId: d.orderId ? String(d.orderId) : undefined,
      discountAmount: Number(d.discountAmount) || 0,
      status: d.status,
      redeemedAt: d.redeemedAt,
      createdAt: String(d.createdAt || ''),
    });
    if (out.length >= 50) break;
  }
  return out;
}

/** Aggregate redemption counts per offerKey (redeemed + reserved). */
export async function getOfferRedemptionCounts(filter: { vendorId?: string; scope?: OfferScope } = {}): Promise<Map<string, { redeemed: number; reserved: number }>> {
  const match: AnyDoc = { status: { $in: ['redeemed', 'reserved'] } };
  if (filter.vendorId) match.vendorId = filter.vendorId;
  if (filter.scope) match.scope = filter.scope;
  const rows = (await OfferRedemptionModel.aggregate([
    { $match: match },
    { $group: { _id: { k: '$offerKey', s: '$status' }, n: { $sum: 1 } } },
  ])) as { _id: { k: string; s: string }; n: number }[];
  const map = new Map<string, { redeemed: number; reserved: number }>();
  for (const r of rows) {
    const cur = map.get(r._id.k) || { redeemed: 0, reserved: 0 };
    if (r._id.s === 'redeemed') cur.redeemed += r.n;
    else if (r._id.s === 'reserved') cur.reserved += r.n;
    map.set(r._id.k, cur);
  }
  return map;
}

/** Build per-offer stats rows for a vendor (their offers + platform offers they redeemed). */
export async function buildOfferStatsForVendor(vendor: Vendor): Promise<OfferRedemptionStats[]> {
  const pool = await resolveCheckoutOfferPool(vendor);
  const [counts, claimCounts] = await Promise.all([
    getOfferRedemptionCounts({ vendorId: vendor.id }),
    getOfferClaimCounts({ vendorId: vendor.id }),
  ]);
  const now = Date.now();
  const out: OfferRedemptionStats[] = [];
  for (const o of pool) {
    const c = counts.get(o.offerKey);
    const redeemed = c?.redeemed || 0;
    const reserved = c?.reserved || 0;
    const validity = isWithinValidity(o, now);
    const expired = Boolean(o.expiresAt && Date.parse(o.expiresAt) < now);
    const claims = claimCounts.get(o.offerKey) || 0;
    out.push({
      offerKey: o.offerKey,
      offerId: o.offerId,
      scope: o.scope,
      vendorId: o.vendorId,
      code: o.code,
      title: o.title,
      redeemed,
      reserved,
      claims,
      totalLimit: o.totalLimit,
      remainingTotal:
        o.totalLimit !== undefined && o.totalLimit !== null
          ? Math.max(0, o.totalLimit - redeemed - reserved)
          : undefined,
      perCustomerLimit: o.perCustomerLimit,
      maxClaims: o.maxClaims,
      remainingClaims:
        o.maxClaims !== undefined && o.maxClaims !== null
          ? Math.max(0, o.maxClaims - claims)
          : undefined,
      startsAt: o.startsAt,
      expiresAt: o.expiresAt,
      active: o.active && validity.ok,
      expired,
    });
  }
  return out;
}

/** Platform-wide stats for Super Admin (all scopes). */
export async function buildOfferStatsForPlatform(): Promise<OfferRedemptionStats[]> {
  const platform = await getPlatformSettings();
  const [counts, claimCounts] = await Promise.all([
    getOfferRedemptionCounts(),
    getOfferClaimCounts(),
  ]);
  const now = Date.now();
  const out: OfferRedemptionStats[] = [];
  const push = (o: ResolvedOffer | null) => {
    if (!o) return;
    const c = counts.get(o.offerKey);
    const redeemed = c?.redeemed || 0;
    const reserved = c?.reserved || 0;
    const validity = isWithinValidity(o, now);
    const expired = Boolean(o.expiresAt && Date.parse(o.expiresAt) < now);
    const claims = claimCounts.get(o.offerKey) || 0;
    out.push({
      offerKey: o.offerKey,
      offerId: o.offerId,
      scope: o.scope,
      vendorId: o.vendorId,
      code: o.code,
      title: o.title,
      redeemed,
      reserved,
      claims,
      totalLimit: o.totalLimit,
      remainingTotal:
        o.totalLimit !== undefined && o.totalLimit !== null
          ? Math.max(0, o.totalLimit - redeemed - reserved)
          : undefined,
      perCustomerLimit: o.perCustomerLimit,
      maxClaims: o.maxClaims,
      remainingClaims:
        o.maxClaims !== undefined && o.maxClaims !== null
          ? Math.max(0, o.maxClaims - claims)
          : undefined,
      startsAt: o.startsAt,
      expiresAt: o.expiresAt,
      active: o.active && validity.ok,
      expired,
    });
  };
  for (const o of platform.specialOffers || []) push(fromSpecialOffer(o, 'platform'));
  push(fromPopup(platform.offerPopup, 'popup'));
  // Include vendor-scoped offers that have redemptions (for admin visibility).
  const vendorKeys = new Set<string>();
  for (const [k] of counts) {
    if (k.startsWith('vendor:') || k.startsWith('popup:vendor') || (k.startsWith('popup:') && !k.startsWith('popup:platform'))) {
      vendorKeys.add(k);
    }
  }
  // Redemptions for vendor offers not in the platform pool — fetch distinct offerKeys.
  const extraKeys = Array.from(vendorKeys).filter((k) => !out.some((s) => s.offerKey === k));
  if (extraKeys.length) {
    const sample = (await OfferRedemptionModel.aggregate([
      { $match: { offerKey: { $in: extraKeys } } },
      { $group: { _id: '$offerKey', code: { $first: '$code' }, title: { $first: '$customerName' }, scope: { $first: '$scope' }, vendorId: { $first: '$vendorId' }, offerId: { $first: '$offerId' } } },
      { $limit: 200 },
    ])) as AnyDoc[];
    for (const s of sample) {
      const c = counts.get(String(s._id));
      out.push({
        offerKey: String(s._id),
        offerId: String(s.offerId || ''),
        scope: (s.scope as OfferScope) || 'vendor',
        vendorId: s.vendorId ? String(s.vendorId) : undefined,
        code: String(s.code || ''),
        title: undefined,
        redeemed: c?.redeemed || 0,
        reserved: c?.reserved || 0,
        active: false,
      });
    }
  }
  return out;
}
