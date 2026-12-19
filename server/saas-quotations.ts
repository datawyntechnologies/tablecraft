import { QuotationModel, DemoEnquiryModel } from './models.js';
import { ambientSession } from './tx.js';
import {
  assignSubscription,
  getSubscriptionPlan,
  listFeatureDefinitions,
  listSubscriptionPlans,
  recordSubscriptionHistory,
  invalidateEntitlementsCache,
} from './saas.js';
import { getVendorById, listVendors } from './store.js';
import { normalizeCouponCode, redeemCoupon, validateCoupon } from './saas-coupons.js';
import type {
  BillingInterval,
  Quotation,
  QuotationInput,
  QuotationRow,
  QuotationTotals,
} from '../src/shared/types.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any>;

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const INTERVALS: BillingInterval[] = ['monthly', 'quarterly', 'half_yearly', 'annual'];

// =========================================================================
// FINANCIAL CALCULATION — all money integer paise, deterministic rounding
// =========================================================================
//
//   base        = customBaseAmountPaise ?? plan.prices[interval] * 100
//   discount    = fixed ? min(discountValue, base)
//                       : min(round(base * discountValue / 100), base)
//   afterDisc   = base - discount
//   serviceBase = afterDisc + setupFeePaise
//   service     = round(serviceBase * serviceChargePercent / 100)
//   taxBase     = serviceBase + service
//   tax         = round(taxBase * taxRatePercent / 100)
//   final       = taxBase + tax
//
// Percentages use Math.round (half-up) on integer paise. Discounts can never
// exceed the base amount, so no total can go negative.

function paise(rupees: number | undefined): number {
  if (rupees === undefined || rupees === null || !Number.isFinite(rupees)) return 0;
  return Math.max(0, Math.round(rupees * 100));
}

function pctOf(amountPaise: number, percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((amountPaise * Math.min(percent, 1000)) / 100);
}

export interface CalcInput {
  basePlanId?: string;
  billingInterval?: BillingInterval;
  customBaseAmountPaise?: number;
  setupFeePaise?: number;
  discountType?: 'none' | 'fixed' | 'percent';
  discountValue?: number;
  serviceChargePercent?: number;
  taxRatePercent?: number;
}

/** Compute totals server-side. `planPriceRupees` is the plan's interval price. */
export function computeQuotationTotals(input: CalcInput, planPriceRupees?: number): QuotationTotals {
  const base =
    input.customBaseAmountPaise !== undefined && Number.isFinite(input.customBaseAmountPaise)
      ? Math.max(0, Math.round(input.customBaseAmountPaise))
      : paise(planPriceRupees);

  let discount = 0;
  if (input.discountType === 'fixed') {
    discount = Math.min(Math.max(0, Math.round(input.discountValue || 0)), base);
  } else if (input.discountType === 'percent') {
    const pct = Math.min(Math.max(0, input.discountValue || 0), 100);
    discount = Math.min(pctOf(base, pct), base);
  }

  const setupFee = Math.max(0, Math.round(input.setupFeePaise || 0));
  const serviceBase = base - discount + setupFee;
  const service = pctOf(serviceBase, input.serviceChargePercent || 0);
  const tax = pctOf(serviceBase + service, input.taxRatePercent || 0);
  const final = serviceBase + service + tax;

  return {
    baseAmountPaise: base,
    discountAmountPaise: discount,
    setupFeePaise: setupFee,
    serviceChargesPaise: service,
    taxAmountPaise: tax,
    finalAmountPaise: final,
  };
}

// =========================================================================
// VALIDATION
// =========================================================================

const VALID_TRANSITIONS: Record<string, string[]> = {
  draft: ['sent', 'rejected', 'expired'],
  sent: ['accepted', 'rejected', 'expired', 'draft'],
  accepted: ['converted', 'expired'],
  rejected: [],
  expired: [],
  converted: [],
};

function validateInput(input: QuotationInput): string | null {
  if (!input.clientName?.trim()) return 'clientName is required.';
  if (input.billingInterval && !INTERVALS.includes(input.billingInterval)) {
    return 'billingInterval must be monthly, quarterly, half_yearly or annual.';
  }
  for (const f of input.customFeatures || []) {
    if (!f.featureKey || typeof f.enabled !== 'boolean') return 'Each custom feature needs featureKey and enabled.';
    if (f.limit !== undefined && f.limit !== 'unlimited' && (!Number.isFinite(f.limit) || (f.limit as number) < 0)) {
      return 'Custom feature limits must be non-negative numbers or "unlimited".';
    }
  }
  for (const l of input.customLimits || []) {
    if (!l.limitKey) return 'Each custom limit needs limitKey.';
    if (l.limit !== 'unlimited' && (!Number.isFinite(l.limit) || (l.limit as number) < 0)) {
      return 'Custom limits must be non-negative numbers or "unlimited".';
    }
  }
  const money = [input.customBaseAmountPaise, input.setupFeePaise, input.discountValue];
  for (const m of money) {
    if (m !== undefined && (!Number.isFinite(m) || m < 0)) return 'Monetary values must be non-negative numbers (paise).';
  }
  if (input.discountType === 'percent' && (input.discountValue || 0) > 100) {
    return 'Percentage discount cannot exceed 100.';
  }
  if ((input.serviceChargePercent || 0) < 0 || (input.serviceChargePercent || 0) > 100) {
    return 'Service charge percent must be 0-100.';
  }
  if ((input.taxRatePercent || 0) < 0 || (input.taxRatePercent || 0) > 100) {
    return 'Tax rate percent must be 0-100.';
  }
  if (input.validUntil && Number.isNaN(Date.parse(input.validUntil))) return 'validUntil must be a valid date.';
  return null;
}

function sanitizeInput(input: QuotationInput): QuotationInput {
  const cleanLimit = (l: unknown): number | 'unlimited' | undefined =>
    l === 'unlimited' ? 'unlimited' : typeof l === 'number' && Number.isFinite(l) && l >= 0 ? Math.floor(l) : undefined;
  return {
    enquiryId: input.enquiryId?.trim() || undefined,
    vendorId: input.vendorId?.trim() || undefined,
    clientName: (input.clientName || '').trim(),
    companyName: input.companyName?.trim() || undefined,
    email: input.email?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    basePlanId: input.basePlanId || undefined,
    billingInterval: input.billingInterval || 'monthly',
    customBaseAmountPaise:
      input.customBaseAmountPaise !== undefined ? Math.max(0, Math.round(input.customBaseAmountPaise)) : undefined,
    customFeatures: (input.customFeatures || [])
      .filter((f) => f?.featureKey)
      .map((f) => ({ featureKey: String(f.featureKey), enabled: f.enabled === true, limit: cleanLimit(f.limit) })),
    customLimits: (input.customLimits || [])
      .filter((l) => l?.limitKey)
      .map((l) => ({ limitKey: String(l.limitKey), limit: cleanLimit(l.limit) ?? 'unlimited' })),
    setupFeePaise: Math.max(0, Math.round(input.setupFeePaise || 0)),
    discountType: input.discountType || 'none',
    discountValue: Math.max(0, Math.round(input.discountValue || 0)),
    serviceChargePercent: Math.min(100, Math.max(0, input.serviceChargePercent || 0)),
    taxRatePercent: Math.min(100, Math.max(0, input.taxRatePercent || 0)),
    validDays: input.validDays !== undefined ? Math.max(1, Math.min(365, Math.floor(input.validDays))) : undefined,
    validUntil: input.validUntil,
    termsAndConditions: input.termsAndConditions?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
  };
}

async function nextQuotationNumber(): Promise<string> {
  // Sequential QT-000001 style numbering; retry on the (rare) unique collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    const count = await QuotationModel.countDocuments();
    const num = `QT-${String(count + 1 + attempt).padStart(6, '0')}`;
    const exists = await QuotationModel.exists({ quotationNumber: num });
    if (!exists) return num;
  }
  return `QT-${Date.now().toString(36).toUpperCase()}`;
}

function resolveValidUntil(input: QuotationInput): string | undefined {
  if (input.validUntil) return new Date(input.validUntil).toISOString();
  if (input.validDays) return new Date(Date.now() + input.validDays * 86400_000).toISOString();
  return undefined;
}

async function computeFor(input: QuotationInput): Promise<QuotationTotals> {
  let planPrice: number | undefined;
  if (input.basePlanId) {
    const plan = await getSubscriptionPlan(input.basePlanId);
    const interval = input.billingInterval || 'monthly';
    planPrice = plan?.prices?.[interval as keyof typeof plan.prices];
  }
  return computeQuotationTotals(input, planPrice);
}

function toQuotation(doc: AnyDoc): Quotation {
  const { _id, ...rest } = doc;
  return {
    id: String(_id),
    ...rest,
    totals: {
      baseAmountPaise: doc.baseAmountPaise ?? 0,
      discountAmountPaise: doc.discountAmountPaise ?? 0,
      setupFeePaise: doc.setupFeePaise ?? 0,
      serviceChargesPaise: doc.serviceChargesPaise ?? 0,
      taxAmountPaise: doc.taxAmountPaise ?? 0,
      finalAmountPaise: doc.finalAmountPaise ?? 0,
    },
  } as Quotation;
}

// =========================================================================
// CRUD
// =========================================================================

export async function previewQuotation(input: QuotationInput) {
  // Validate the RAW input first — sanitizeInput clamps negatives, which
  // would silently mask invalid client values.
  const rawErr = validateInput(input);
  if (rawErr) return { error: rawErr };
  const clean = sanitizeInput(input);
  const err = validateInput(clean);
  if (err) return { error: err };
  const totals = await computeFor(clean);
  let planName: string | undefined;
  if (clean.basePlanId) planName = (await getSubscriptionPlan(clean.basePlanId))?.name;
  return { totals, planName, input: clean };
}

export async function createQuotation(input: QuotationInput, actorId?: string): Promise<{ quotation?: Quotation; error?: string }> {
  const rawErr = validateInput(input);
  if (rawErr) return { error: rawErr };
  const clean = sanitizeInput(input);
  if (clean.enquiryId) {
    const enq = (await DemoEnquiryModel.findById(clean.enquiryId).lean()) as AnyDoc;
    if (!enq) return { error: 'Linked lead/enquiry not found.' };
    // Pre-fill client fields from the lead when not explicitly provided.
    if (!input.clientName?.trim()) clean.clientName = enq.name || enq.restaurantName || '';
    if (!clean.companyName) clean.companyName = enq.restaurantName;
    if (!clean.email) clean.email = enq.email;
    if (!clean.phone) clean.phone = enq.phone;
    if (!clean.basePlanId && enq.selectedPlanId) clean.basePlanId = enq.selectedPlanId;
  }
  const err = validateInput(clean);
  if (err) return { error: err };
  if (clean.basePlanId && !(await getSubscriptionPlan(clean.basePlanId))) {
    return { error: 'Selected plan not found.' };
  }
  const totals = await computeFor(clean);
  const now = nowIso();
  const docData = {
    _id: newId('quo'),
    quotationNumber: await nextQuotationNumber(),
    ...clean,
    validUntil: resolveValidUntil(clean),
    customFeatures: clean.customFeatures || [],
    customLimits: clean.customLimits || [],
    ...totals,
    currency: 'INR',
    status: 'draft',
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await QuotationModel.insertMany([docData], { session: ambientSession() });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { error: 'Quotation number collision — retry.' };
    throw e;
  }
  return { quotation: toQuotation(docData as AnyDoc) };
}

export async function listQuotations(query: {
  status?: string;
  q?: string;
  planId?: string;
  enquiryId?: string;
  vendorId?: string;
  from?: string;
  to?: string;
  limit?: number;
}): Promise<QuotationRow[]> {
  const filter: AnyDoc = {};
  if (query.status) filter.status = query.status;
  if (query.planId) filter.basePlanId = query.planId;
  if (query.enquiryId) filter.enquiryId = query.enquiryId;
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = query.from;
    if (query.to) filter.createdAt.$lte = query.to;
  }
  if (query.q?.trim()) {
    const rx = new RegExp(query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { quotationNumber: rx },
      { clientName: rx },
      { companyName: rx },
      { email: rx },
      { phone: rx },
    ];
  }
  const docs = (await QuotationModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(query.limit || 300, 1000))
    .lean()) as AnyDoc[];

  const [vendors, plans, enquiries] = await Promise.all([
    listVendors(),
    listSubscriptionPlans({ includeArchived: true }),
    docs.some((d) => d.enquiryId)
      ? DemoEnquiryModel.find({ _id: { $in: docs.map((d) => d.enquiryId).filter(Boolean) } }).lean()
      : Promise.resolve([]),
  ]);
  const vendorName = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName]));
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  const enqName = new Map((enquiries as AnyDoc[]).map((e) => [e._id, e.restaurantName || e.name]));

  return docs.map((d) => ({
    ...toQuotation(d),
    vendorName: d.vendorId ? vendorName.get(d.vendorId) : undefined,
    planName: d.basePlanId ? planName.get(d.basePlanId) : undefined,
    enquiryName: d.enquiryId ? enqName.get(d.enquiryId) : undefined,
  }));
}

export async function getQuotation(id: string): Promise<QuotationRow | null> {
  const doc = (await QuotationModel.findById(id).lean()) as AnyDoc;
  if (!doc) return null;
  // Enrich single doc directly.
  const vendors = await listVendors();
  const plans = await listSubscriptionPlans({ includeArchived: true });
  const vendorName = new Map(vendors.map((v) => [v.id, v.settings?.restaurantName]));
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  let enquiryName: string | undefined;
  if (doc.enquiryId) {
    const enq = (await DemoEnquiryModel.findById(doc.enquiryId).lean()) as AnyDoc;
    enquiryName = enq ? enq.restaurantName || enq.name : undefined;
  }
  return {
    ...toQuotation(doc),
    vendorName: doc.vendorId ? vendorName.get(doc.vendorId) : undefined,
    planName: doc.basePlanId ? planName.get(doc.basePlanId) : undefined,
    enquiryName,
  };
}

/** Lazily expire sent/accepted quotations past validUntil. Returns the doc. */
async function getLiveQuotation(id: string): Promise<AnyDoc | null> {
  const doc = (await QuotationModel.findById(id).lean()) as AnyDoc;
  if (!doc) return null;
  if (
    (doc.status === 'sent' || doc.status === 'accepted') &&
    doc.validUntil &&
    Date.parse(doc.validUntil) < Date.now()
  ) {
    await QuotationModel.updateOne(
      { _id: id, status: doc.status },
      { $set: { status: 'expired', updatedAt: nowIso() } },
      { session: ambientSession() }
    );
    doc.status = 'expired';
  }
  return doc;
}

export async function updateQuotation(id: string, input: QuotationInput): Promise<{ quotation?: Quotation; error?: string }> {
  const existing = await getLiveQuotation(id);
  if (!existing) return { error: 'Quotation not found.' };
  if (existing.status !== 'draft') return { error: 'Only draft quotations can be edited. Duplicate it to make changes.' };
  // Reject negative monetary patch values before sanitize clamps them.
  for (const m of [input.customBaseAmountPaise, input.setupFeePaise, input.discountValue]) {
    if (m !== undefined && (!Number.isFinite(m) || m < 0)) return { error: 'Monetary values must be non-negative numbers (paise).' };
  }

  // Merge: sanitized patch over existing values, then validate the result.
  const patch = sanitizeInput({ ...toQuotation(existing), ...input });
  const merged: QuotationInput = {
    enquiryId: existing.enquiryId || patch.enquiryId,
    vendorId: patch.vendorId ?? existing.vendorId,
    clientName: patch.clientName || existing.clientName,
    companyName: patch.companyName ?? existing.companyName,
    email: patch.email ?? existing.email,
    phone: patch.phone ?? existing.phone,
    basePlanId: patch.basePlanId ?? existing.basePlanId,
    billingInterval: patch.billingInterval ?? existing.billingInterval,
    customBaseAmountPaise: patch.customBaseAmountPaise ?? existing.customBaseAmountPaise,
    customFeatures: input.customFeatures !== undefined ? patch.customFeatures : existing.customFeatures,
    customLimits: input.customLimits !== undefined ? patch.customLimits : existing.customLimits,
    setupFeePaise: patch.setupFeePaise ?? existing.setupFeePaise,
    discountType: patch.discountType ?? existing.discountType,
    discountValue: patch.discountValue ?? existing.discountValue,
    serviceChargePercent: patch.serviceChargePercent ?? existing.serviceChargePercent,
    taxRatePercent: patch.taxRatePercent ?? existing.taxRatePercent,
    validDays: patch.validDays ?? existing.validDays,
    validUntil: input.validUntil !== undefined ? patch.validUntil : existing.validUntil,
    termsAndConditions: input.termsAndConditions !== undefined ? patch.termsAndConditions : existing.termsAndConditions,
    notes: input.notes !== undefined ? patch.notes : existing.notes,
  };
  const err = validateInput(merged);
  if (err) return { error: err };
  if (merged.basePlanId && !(await getSubscriptionPlan(merged.basePlanId))) return { error: 'Selected plan not found.' };
  const totals = await computeFor(merged);
  const now = nowIso();
  const $set: AnyDoc = {
    vendorId: merged.vendorId || null,
    clientName: merged.clientName,
    companyName: merged.companyName || null,
    email: merged.email || null,
    phone: merged.phone || null,
    basePlanId: merged.basePlanId || null,
    billingInterval: merged.billingInterval || 'monthly',
    customBaseAmountPaise: merged.customBaseAmountPaise ?? null,
    customFeatures: merged.customFeatures || [],
    customLimits: merged.customLimits || [],
    discountType: merged.discountType || 'none',
    discountValue: merged.discountValue || 0,
    serviceChargePercent: merged.serviceChargePercent || 0,
    taxRatePercent: merged.taxRatePercent || 0,
    validUntil: resolveValidUntil(merged) || null,
    termsAndConditions: merged.termsAndConditions || null,
    notes: merged.notes || null,
    ...totals,
    updatedAt: now,
  };
  await QuotationModel.updateOne({ _id: id, status: 'draft' }, { $set }, { session: ambientSession() });
  const fresh = (await QuotationModel.findById(id).lean()) as AnyDoc;
  return { quotation: toQuotation(fresh) };
}

export async function duplicateQuotation(id: string, actorId?: string): Promise<{ quotation?: Quotation; error?: string }> {
  const src = (await QuotationModel.findById(id).lean()) as AnyDoc;
  if (!src) return { error: 'Quotation not found.' };
  const { _id, quotationNumber, status, acceptedSnapshot, createdBy, sentAt, acceptedAt, acceptedBy, rejectedAt, convertedAt, convertedSubscriptionId, createdAt, updatedAt, ...rest } = src;
  void _id; void quotationNumber; void status; void acceptedSnapshot; void createdBy;
  void sentAt; void acceptedAt; void acceptedBy; void rejectedAt; void convertedAt; void convertedSubscriptionId; void createdAt; void updatedAt;
  const now = nowIso();
  const docData = {
    ...rest,
    _id: newId('quo'),
    quotationNumber: await nextQuotationNumber(),
    status: 'draft',
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  };
  await QuotationModel.insertMany([docData], { session: ambientSession() });
  return { quotation: toQuotation(docData as AnyDoc) };
}

/**
 * Hard-delete a quotation. Only draft quotations may be deleted — sent,
 * accepted, rejected, expired or converted quotations are business records
 * (accepted ones may have produced a subscription) and must be preserved.
 */
export async function deleteQuotation(id: string): Promise<{ deleted?: boolean; error?: string }> {
  const doc = (await QuotationModel.findById(id).lean()) as AnyDoc;
  if (!doc) return { error: 'Quotation not found.' };
  if (doc.status !== 'draft') {
    return { error: 'Only draft quotations can be deleted. Duplicate or reject it instead to preserve the record.' };
  }
  await QuotationModel.deleteOne({ _id: id, status: 'draft' }, { session: ambientSession() });
  return { deleted: true };
}

export async function transitionQuotation(
  id: string,
  action: 'send' | 'accept' | 'reject' | 'expire' | 'reopen',
  actorId?: string
): Promise<{ quotation?: Quotation; error?: string }> {
  const doc = await getLiveQuotation(id);
  if (!doc) return { error: 'Quotation not found.' };
  const now = nowIso();
  const cur = doc.status as string;

  const target =
    action === 'send' ? 'sent'
    : action === 'accept' ? 'accepted'
    : action === 'reject' ? 'rejected'
    : action === 'expire' ? 'expired'
    : 'draft'; // reopen

  const allowed = VALID_TRANSITIONS[cur] || [];
  // 'reopen' maps accepted? No — reopen only sent->draft per transitions table.
  if (action === 'reopen') {
    if (cur !== 'sent') return { error: `Cannot reopen a ${cur} quotation.` };
  } else if (!allowed.includes(target)) {
    return { error: `Cannot ${action} a ${cur} quotation.` };
  }

  const $set: AnyDoc = { status: target, updatedAt: now };
  if (target === 'sent') $set.sentAt = now;
  if (target === 'accepted') {
    $set.acceptedAt = now;
    $set.acceptedBy = actorId;
    // Freeze the accepted terms — later plan/price edits must not rewrite history.
    $set.acceptedSnapshot = {
      quotationNumber: doc.quotationNumber,
      inputs: {
        clientName: doc.clientName, companyName: doc.companyName, email: doc.email, phone: doc.phone,
        basePlanId: doc.basePlanId, billingInterval: doc.billingInterval,
        customBaseAmountPaise: doc.customBaseAmountPaise,
        customFeatures: doc.customFeatures, customLimits: doc.customLimits,
        setupFeePaise: doc.setupFeePaise, discountType: doc.discountType, discountValue: doc.discountValue,
        serviceChargePercent: doc.serviceChargePercent, taxRatePercent: doc.taxRatePercent,
        validUntil: doc.validUntil, termsAndConditions: doc.termsAndConditions,
      },
      totals: {
        baseAmountPaise: doc.baseAmountPaise, discountAmountPaise: doc.discountAmountPaise,
        setupFeePaise: doc.setupFeePaise, serviceChargesPaise: doc.serviceChargesPaise,
        taxAmountPaise: doc.taxAmountPaise, finalAmountPaise: doc.finalAmountPaise,
        currency: doc.currency,
      },
      acceptedAt: now, acceptedBy: actorId,
    };
  }
  if (target === 'rejected') $set.rejectedAt = now;

  const res = await QuotationModel.updateOne({ _id: id, status: cur }, { $set }, { session: ambientSession() });
  if (res.modifiedCount === 0) return { error: 'Quotation status changed concurrently — retry.' };
  const fresh = (await QuotationModel.findById(id).lean()) as AnyDoc;
  return { quotation: toQuotation(fresh) };
}

// =========================================================================
// CONVERSION — accepted quotation -> subscription
// =========================================================================

export async function convertQuotation(
  id: string,
  opts: { vendorId?: string; actorId?: string; couponCode?: string }
): Promise<{ subscriptionId?: string; vendorId?: string; coupon?: { discountAmountPaise: number; finalAmountPaise: number }; couponError?: string; error?: string }> {
  const doc = await getLiveQuotation(id);
  if (!doc) return { error: 'Quotation not found.' };
  if (doc.status === 'converted' && doc.convertedSubscriptionId) {
    return { error: `Already converted (subscription ${doc.convertedSubscriptionId}).`, subscriptionId: doc.convertedSubscriptionId };
  }
  if (doc.status !== 'accepted') return { error: 'Only accepted quotations can be converted.' };

  // Resolve target vendor: explicit > quotation.vendorId > linked lead's demo vendor.
  let vendorId = opts.vendorId || doc.vendorId;
  if (!vendorId && doc.enquiryId) {
    const enq = (await DemoEnquiryModel.findById(doc.enquiryId).lean()) as AnyDoc;
    vendorId = enq?.demoVendorId || undefined;
  }
  if (!vendorId) {
    return { error: 'No customer account linked. Convert the lead to a customer first, or pass vendorId.' };
  }
  const vendor = await getVendorById(vendorId);
  if (!vendor) return { error: 'Target vendor not found.' };

  // Build overrides from the ACCEPTED SNAPSHOT (frozen terms), not live fields.
  const snap = (doc.acceptedSnapshot || {}) as AnyDoc;
  const snapInputs = (snap.inputs || {}) as AnyDoc;
  const snapTotals = (snap.totals || {}) as AnyDoc;
  const customFeatures = (snapInputs.customFeatures || doc.customFeatures || []) as AnyDoc[];
  const customLimits = (snapInputs.customLimits || doc.customLimits || []) as AnyDoc[];

  const defs = await listFeatureDefinitions();
  const limitKeyByFeature = new Map(defs.map((d) => [d.key, d.limitKey]));

  const limitOverrides: Record<string, number | 'unlimited'> = {};
  for (const l of customLimits) {
    if (l?.limitKey) limitOverrides[l.limitKey] = l.limit === 'unlimited' ? 'unlimited' : Number(l.limit);
  }
  const featureOverrides: Record<string, { enabled?: boolean; limit?: number | 'unlimited' }> = {};
  for (const f of customFeatures) {
    if (!f?.featureKey) continue;
    featureOverrides[f.featureKey] = { enabled: f.enabled === true, limit: f.limit };
    // Feature-level numeric limits also feed the limitKey override channel.
    const lk = limitKeyByFeature.get(f.featureKey);
    if (lk && typeof f.limit === 'number') limitOverrides[lk] = f.limit;
    if (lk && f.limit === 'unlimited') limitOverrides[lk] = 'unlimited';
  }

  const interval = (snapInputs.billingInterval || doc.billingInterval || 'monthly') as BillingInterval;

  // Recurring charge = accepted quotation final minus the one-time setup fee
  // (service charges and taxes recur with billing). Module 9.8 MRR input.
  const quoteFinal = snapTotals?.finalAmountPaise ?? doc.finalAmountPaise ?? 0;
  const quoteSetupFee = snapTotals?.setupFeePaise ?? doc.setupFeePaise ?? 0;
  const recurringPaise = Math.max(0, quoteFinal - quoteSetupFee);

  // Optional SaaS coupon — validated up-front (read-only), redeemed after the
  // subscription exists. Eligible amount = recurring quotation charge (the
  // one-time setup fee is not discountable).
  const couponCode = opts.couponCode ? normalizeCouponCode(opts.couponCode) : undefined;
  let couponCheck;
  if (couponCode) {
    couponCheck = await validateCoupon({
      code: couponCode,
      vendorId,
      planId: doc.basePlanId || snapInputs.basePlanId,
      billingInterval: interval,
      amountPaise: recurringPaise,
    });
    if (!couponCheck.valid) return { error: `Coupon rejected: ${couponCheck.reason}` };
  }

  const sub = await assignSubscription(
    vendorId,
    {
      planId: doc.basePlanId || snapInputs.basePlanId,
      billingInterval: interval,
      status: 'active',
      paymentStatus: 'manual', // never counted as collected revenue
      isTrial: false,
      adminNotes: `Converted from quotation ${doc.quotationNumber} (${doc.clientName})`,
      limitOverrides: Object.keys(limitOverrides).length ? limitOverrides : undefined,
      featureOverrides: Object.keys(featureOverrides).length ? featureOverrides : undefined,
      recurringAmountPaise: recurringPaise,
    },
    opts.actorId
  );

  // Redeem the coupon against the new subscription (post-assign). Validation
  // already passed; a failure here is reported but does not roll back the
  // subscription — the admin can void/retry manually.
  let couponResult: { discountAmountPaise: number; finalAmountPaise: number } | undefined;
  let couponError: string | undefined;
  if (couponCode && couponCheck?.valid) {
    const r = await redeemCoupon({
      code: couponCode,
      vendorId,
      subscriptionId: sub.id,
      quotationId: doc._id ? String(doc._id) : undefined,
      originalAmountPaise: couponCheck.originalAmountPaise || 0,
    });
    if (r.error) couponError = r.error;
    else couponResult = { discountAmountPaise: r.discountAmountPaise || 0, finalAmountPaise: r.finalAmountPaise || 0 };
  }

  const now = nowIso();
  // Atomic guard: only the first converter wins.
  const res = await QuotationModel.updateOne(
    { _id: id, status: 'accepted' },
    {
      $set: {
        status: 'converted',
        convertedAt: now,
        convertedSubscriptionId: sub.id,
        vendorId,
        updatedAt: now,
      },
    },
    { session: ambientSession() }
  );
  if (res.modifiedCount === 0) {
    // Lost the race — subscription was still created; report honestly.
    return { error: 'Quotation was converted concurrently.', subscriptionId: sub.id, vendorId };
  }

  if (doc.enquiryId) {
    await DemoEnquiryModel.updateOne(
      { _id: doc.enquiryId },
      {
        $set: { status: 'converted', demoVendorId: vendorId, convertedSubscriptionId: sub.id, convertedAt: now, updatedAt: now },
        $push: { statusHistory: { status: 'converted', at: now, by: opts.actorId, note: `Converted via quotation ${doc.quotationNumber}` } },
      },
      { session: ambientSession() }
    ).catch(() => undefined);
  }
  await recordSubscriptionHistory({
    vendorId,
    action: 'converted',
    toPlanId: sub.planId,
    actorId: opts.actorId,
    notes: `From quotation ${doc.quotationNumber} — final ${doc.finalAmountPaise} paise (${doc.currency})`,
  }).catch(() => undefined);
  invalidateEntitlementsCache(vendorId);
  return { subscriptionId: sub.id, vendorId, coupon: couponResult, couponError };
}

/** Expire sent/accepted quotations past validUntil. Called by the SaaS job. */
export async function expireOverdueQuotations(): Promise<number> {
  const res = await QuotationModel.updateMany(
    {
      status: { $in: ['sent', 'accepted'] },
      validUntil: { $lt: nowIso() },
    },
    { $set: { status: 'expired', updatedAt: nowIso() } },
    { session: ambientSession() }
  );
  return res.modifiedCount || 0;
}

/** Quotation counts per enquiry for the Leads view. */
export async function quotationCountsByEnquiry(enquiryIds: string[]): Promise<Map<string, { count: number; latestStatus?: string }>> {
  const map = new Map<string, { count: number; latestStatus?: string }>();
  if (!enquiryIds.length) return map;
  const docs = (await QuotationModel.find({ enquiryId: { $in: enquiryIds } })
    .sort({ createdAt: -1 })
    .lean()) as AnyDoc[];
  for (const d of docs) {
    const cur = map.get(d.enquiryId) || { count: 0 };
    cur.count += 1;
    if (!cur.latestStatus) cur.latestStatus = d.status;
    map.set(d.enquiryId, cur);
  }
  return map;
}
