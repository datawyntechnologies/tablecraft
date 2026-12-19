import {
  DemoEnquiryModel,
  FeatureDefinitionModel,
  RateLimitModel,
  SaasNotificationModel,
  SubscriptionHistoryModel,
  SubscriptionModel,
  SubscriptionPlanModel,
  TableModel,
  MenuItemModel,
  UserModel,
  VendorModel,
} from './models.js';
import {
  getPlatformSettings,
  getVendorById,
  listVendors,
  updatePlatformSettings,
  ambientSession,
} from './store.js';
import { allModulesEnabled } from './seed.js';
import type {
  BillingInterval,
  DemoEnquiry,
  DemoEnquiryStatus,
  LeadSource,
  EffectiveEntitlements,
  FeatureCategoryKey,
  FeatureDefinition,
  PlanFeatureAssignment,
  SaasNotification,
  SaasSettings,
  SidebarModuleKey,
  SubscriptionHistoryEntry,
  SubscriptionPlan,
  SubscriptionStatus,
  DemoSubscriptionInfo,
  Vendor,
  VendorSubscription,
} from '../src/shared/types.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDoc = Record<string, any> & { _id?: any; id?: any };

function dom<T>(doc: AnyDoc | null | undefined): T | undefined {
  if (doc == null) return undefined;
  const { _id, ...rest } = doc;
  const id = (_id ?? doc.id) as string | undefined;
  return { ...rest, id } as T;
}

function domMany<T>(docs: AnyDoc[]): T[] {
  return docs.map((d) => dom<T>(d) as T);
}

function doc<T extends { id?: string }>(obj: T): AnyDoc {
  const { id, _id, ...rest } = obj as AnyDoc;
  const docId = (id ?? _id) as string | undefined;
  return docId ? { ...rest, _id: docId } : rest;
}

const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// =========================================================================
// DEFAULT SAAS SETTINGS
// =========================================================================
export function defaultSaasSettings(): SaasSettings {
  return {
    pricing: {
      showPricingSection: true,
      showPackagePrices: true,
      showBillingIntervalSelector: true,
      showFeatureComparisonTable: true,
      showSetupFees: true,
      showDiscounts: true,
      showFreeDemoCta: true,
      hiddenPlanIds: [],
    },
    landing: {
      pricingTitle: 'Simple, transparent pricing',
      pricingSubtitle: 'Choose the plan that fits your restaurant',
      pricingDescription:
        'Every plan includes the full TableCraft platform. Upgrade, downgrade, or switch plans at any time.',
      pricingCtaText: 'Get Started',
      demoCtaText: 'Get Free Demo',
      recommendedLabel: 'Most Popular',
      contactSalesText: 'Contact Sales',
      trialAnnouncement: '',
      demoCtaPlacements: {
        hero: true,
        navbar: true,
        pricing: true,
        packageCards: true,
        footer: true,
        contact: true,
      },
    },
    demoAccessDays: 14,
    demoReminders: { enabled3d: true, enabled1d: true, enabledExpiry: true },
    renewalReminders: {
      enabled: true,
      remind7d: true,
      remind3d: true,
      remind1d: true,
      onExpiry: true,
      channels: { inApp: true, email: false, whatsapp: false },
    },
    upgradeSuggestions: {
      enabled: true,
      thresholdPercent: 80,
      ruleLimitThreshold: true,
      ruleFeatureLocked: true,
      ruleConsistentUsage: true,
      consistentDays: 7,
      customMessage: '',
    },
    defaultPlanId: undefined,
  };
}

// =========================================================================
// FEATURE CATALOG (seeded once; admin-editable afterwards)
// =========================================================================
interface FeatureSeed {
  key: string;
  name: string;
  description: string;
  category: FeatureCategoryKey;
  module?: SidebarModuleKey;
  entitlementKey?: 'whatsappAlerts' | 'emailAlerts';
  limitKey?: string;
  implemented: boolean;
}

const FEATURE_CATALOG: FeatureSeed[] = [
  // Customer Experience
  { key: 'qr_menu', name: 'QR-based digital menu', description: 'Table QR codes open a live digital menu for guests.', category: 'customer_experience', implemented: true },
  { key: 'online_ordering', name: 'Online ordering', description: 'Guests can place Dine-In, Takeaway and Delivery orders online.', category: 'customer_experience', module: 'overview', implemented: true },
  { key: 'categories_filters', name: 'Food categories & filters', description: 'Menu categories, dietary tags and availability filters.', category: 'customer_experience', module: 'menu', implemented: true },
  { key: 'shopping_cart', name: 'Shopping cart', description: 'Customers build carts with modifiers before checkout.', category: 'customer_experience', implemented: true },
  { key: 'coupon_application', name: 'Coupon application', description: 'Promo codes and special offers at checkout.', category: 'customer_experience', module: 'offers', implemented: true },
  { key: 'order_tracking', name: 'Order tracking', description: 'Live order status page for customers.', category: 'customer_experience', module: 'live_orders', implemented: true },
  { key: 'customer_profiles', name: 'Customer profiles', description: 'Customer records, spend history and tags.', category: 'customer_experience', module: 'crm', implemented: true },
  { key: 'customer_reviews', name: 'Customer reviews', description: 'Ratings and reviews with vendor replies.', category: 'customer_experience', module: 'reviews', implemented: true },
  // Restaurant Management
  { key: 'menu_management', name: 'Menu management', description: 'Dishes, categories, modifiers, dietary tags and availability.', category: 'restaurant_management', module: 'menu', implemented: true },
  { key: 'product_management', name: 'Product management', description: 'Full product catalogue management.', category: 'restaurant_management', module: 'menu', implemented: true },
  { key: 'table_management', name: 'Table management', description: 'Floor tables, zones, capacity and status.', category: 'restaurant_management', module: 'qr_tables', limitKey: 'tables', implemented: true },
  { key: 'qr_generation', name: 'QR code generation', description: 'Downloadable table QR codes.', category: 'restaurant_management', module: 'qr_tables', implemented: true },
  { key: 'order_management', name: 'Order management', description: 'Live orders, status progression and cancellation.', category: 'restaurant_management', module: 'live_orders', implemented: true },
  { key: 'kitchen_display', name: 'Kitchen Display System', description: 'Real-time kitchen order tickets (KOT).', category: 'restaurant_management', module: 'live_orders', implemented: true },
  { key: 'customer_management', name: 'Customer management', description: 'CRM: profiles, visit counts, VIP tags.', category: 'restaurant_management', module: 'crm', implemented: true },
  { key: 'coupon_management', name: 'Coupon management', description: 'Special offers, promo codes and popups.', category: 'restaurant_management', module: 'offers', implemented: true },
  // Business Management
  { key: 'sales_analytics', name: 'Sales analytics', description: 'Revenue, category mix and payment breakdowns.', category: 'business_management', module: 'analytics', implemented: true },
  { key: 'reports', name: 'Reports', description: 'Exportable business reports.', category: 'business_management', module: 'analytics', implemented: true },
  { key: 'pos_billing', name: 'POS & billing', description: 'Counter billing, table billing, GST receipts and split payments.', category: 'business_management', module: 'pos_billing', implemented: true },
  { key: 'staff_management', name: 'Staff management', description: 'Dashboard staff accounts.', category: 'business_management', module: 'users', limitKey: 'staff_users', implemented: true },
  { key: 'role_permissions', name: 'Role-based permissions', description: 'Custom roles and granular module permissions.', category: 'business_management', module: 'users', implemented: true },
  { key: 'multiple_branches', name: 'Multiple branches', description: 'Operate more than one outlet under one account.', category: 'business_management', limitKey: 'branches', implemented: false },
  { key: 'advanced_settings', name: 'Advanced settings', description: 'SEO, order types, payment methods and branding.', category: 'business_management', module: 'settings', implemented: true },
  // Marketing
  { key: 'promotional_offers', name: 'Promotional offers', description: 'Special offer cards and promo code generator.', category: 'marketing', module: 'offers', implemented: true },
  { key: 'discount_campaigns', name: 'Discount campaigns', description: 'Broadcast campaigns to customer segments.', category: 'marketing', module: 'campaigns', implemented: true },
  { key: 'customer_engagement', name: 'Customer engagement', description: 'WhatsApp and email outreach to customers.', category: 'marketing', module: 'campaigns', implemented: true },
  { key: 'whatsapp_notifications', name: 'WhatsApp notifications', description: 'Order alerts and campaigns over WhatsApp.', category: 'marketing', entitlementKey: 'whatsappAlerts', implemented: true },
  { key: 'email_notifications', name: 'Email notifications', description: 'Order alerts, invoices and email campaigns.', category: 'marketing', entitlementKey: 'emailAlerts', implemented: true },
];

// =========================================================================
// DEFAULT PLANS (seeded once, fully editable afterwards)
// =========================================================================
function planFeature(featureId: string, enabled: boolean, limit?: number | 'unlimited'): PlanFeatureAssignment {
  return { featureId, enabled, ...(limit !== undefined ? { limit } : {}) };
}

function defaultPlanAssignments(tier: 'starter' | 'growth' | 'professional' | 'enterprise'): PlanFeatureAssignment[] {
  const f = (key: string) => `feat-${key}`;
  const all = (keys: string[], limit?: number | 'unlimited') => keys.map((k) => planFeature(f(k), true, limit));
  const baseCustomer = ['qr_menu', 'online_ordering', 'categories_filters', 'shopping_cart', 'order_tracking', 'customer_reviews'];
  const baseMgmt = ['menu_management', 'product_management', 'order_management', 'kitchen_display', 'coupon_management', 'advanced_settings'];

  if (tier === 'starter') {
    return [
      ...all([...baseCustomer, 'coupon_application'], 'unlimited'),
      ...all(['table_management', 'qr_generation'], 10),
      ...all(baseMgmt.filter((k) => k !== 'coupon_management')),
      ...all(['promotional_offers']),
      planFeature(f('staff_management'), true, 1),
      planFeature(f('role_permissions'), false),
      planFeature(f('sales_analytics'), false),
      planFeature(f('reports'), false),
      planFeature(f('pos_billing'), false),
      planFeature(f('customer_profiles'), false),
      planFeature(f('customer_management'), false),
      planFeature(f('discount_campaigns'), false),
      planFeature(f('customer_engagement'), false),
      planFeature(f('whatsapp_notifications'), false),
      planFeature(f('email_notifications'), false),
      planFeature(f('multiple_branches'), false),
    ];
  }
  if (tier === 'growth') {
    return [
      ...all(baseCustomer, 'unlimited'),
      ...all(['table_management', 'qr_generation'], 30),
      ...all(baseMgmt, 'unlimited'),
      ...all(['customer_profiles', 'customer_management', 'role_permissions'], 'unlimited'),
      planFeature(f('staff_management'), true, 5),
      ...all(['sales_analytics', 'reports', 'pos_billing', 'discount_campaigns', 'customer_engagement'], 'unlimited'),
      planFeature(f('whatsapp_notifications'), true),
      planFeature(f('email_notifications'), true),
      planFeature(f('multiple_branches'), false),
    ];
  }
  if (tier === 'professional') {
    return [
      ...all([...baseCustomer, 'coupon_application'], 'unlimited'),
      ...all(['table_management', 'qr_generation'], 'unlimited'),
      ...all(baseMgmt, 'unlimited'),
      ...all(['customer_profiles', 'customer_management', 'staff_management', 'role_permissions', 'sales_analytics', 'reports', 'pos_billing', 'discount_campaigns', 'customer_engagement', 'whatsapp_notifications', 'email_notifications'], 'unlimited'),
      planFeature(f('multiple_branches'), false),
    ];
  }
  // enterprise
  return [
    ...all(FEATURE_CATALOG.map((x) => x.key), 'unlimited'),
    planFeature(f('multiple_branches'), true, 'unlimited'),
  ];
}

function defaultPlans(): SubscriptionPlan[] {
  const now = nowIso();
  const base = {
    currency: 'INR',
    active: true,
    archived: false,
    publiclyVisible: true,
    showPricingCard: true,
    createdAt: now,
    updatedAt: now,
  };
  return [
    {
      ...base,
      id: 'plan-starter',
      code: 'starter',
      name: 'Starter',
      description: 'Everything you need to put your menu and ordering online.',
      badge: '',
      ctaText: 'Start Free Trial',
      recommended: false,
      prices: { monthly: 999, quarterly: 2699, half_yearly: 4999, annual: 9999 },
      originalPrices: { monthly: 1299, quarterly: 3499, half_yearly: 6499, annual: 12999 },
      discountPercent: 0,
      setupFee: 0,
      freeTrialDays: 14,
      customQuote: false,
      displayOrder: 1,
      features: defaultPlanAssignments('starter'),
    },
    {
      ...base,
      id: 'plan-growth',
      code: 'growth',
      name: 'Growth',
      description: 'CRM, campaigns, analytics and POS for growing restaurants.',
      badge: 'Most Popular',
      ctaText: 'Start Free Trial',
      recommended: true,
      prices: { monthly: 2499, quarterly: 6749, half_yearly: 12499, annual: 24999 },
      originalPrices: { monthly: 3299, quarterly: 8999, half_yearly: 16999, annual: 32999 },
      discountPercent: 0,
      setupFee: 499,
      freeTrialDays: 14,
      customQuote: false,
      displayOrder: 2,
      features: defaultPlanAssignments('growth'),
    },
    {
      ...base,
      id: 'plan-professional',
      code: 'professional',
      name: 'Professional',
      description: 'Unlimited tables, staff roles, POS and advanced analytics.',
      badge: '',
      ctaText: 'Start Free Trial',
      recommended: false,
      prices: { monthly: 5999, quarterly: 16199, half_yearly: 29999, annual: 59999 },
      originalPrices: { monthly: 7999, quarterly: 21599, half_yearly: 39999, annual: 79999 },
      discountPercent: 0,
      setupFee: 999,
      freeTrialDays: 14,
      customQuote: false,
      displayOrder: 3,
      features: defaultPlanAssignments('professional'),
    },
    {
      ...base,
      id: 'plan-enterprise',
      code: 'enterprise',
      name: 'Enterprise',
      description: 'Custom limits, multiple branches and dedicated support.',
      badge: '',
      ctaText: 'Contact Sales',
      recommended: false,
      prices: {},
      customQuote: true,
      setupFee: 0,
      freeTrialDays: 0,
      displayOrder: 4,
      features: defaultPlanAssignments('enterprise'),
    },
  ];
}

// =========================================================================
// SEEDING (idempotent — only populates empty collections)
// =========================================================================
export async function ensureSaasSeeded(): Promise<void> {
  try {
    const featCount = await FeatureDefinitionModel.estimatedDocumentCount();
    if (featCount === 0) {
      const now = nowIso();
      await FeatureDefinitionModel.insertMany(
        FEATURE_CATALOG.map((f, i) =>
          doc({
            id: `feat-${f.key}`,
            ...f,
            active: true,
            displayOrder: i,
            createdAt: now,
            updatedAt: now,
          })
        ),
        { ordered: false, session: ambientSession() }
      );
    }
    const planCount = await SubscriptionPlanModel.estimatedDocumentCount();
    if (planCount === 0) {
      await SubscriptionPlanModel.insertMany(defaultPlans().map(doc), {
        ordered: false,
        session: ambientSession(),
      });
    }
    // Ensure platform settings carry default saas config.
    const settings = await getPlatformSettings();
    if (!settings.saas) {
      await updatePlatformSettings({ saas: defaultSaasSettings() });
    }
  } catch (err) {
    console.error('SaaS seeding failed:', (err as Error).message);
  }
}

// =========================================================================
// SAAS SETTINGS (pricing visibility + landing content)
// =========================================================================
export async function getSaasSettings(): Promise<SaasSettings> {
  const settings = await getPlatformSettings();
  const def = defaultSaasSettings();
  const s = settings.saas;
  return {
    pricing: { ...def.pricing, ...(s?.pricing || {}) },
    landing: {
      ...def.landing,
      ...(s?.landing || {}),
      demoCtaPlacements: { ...def.landing.demoCtaPlacements, ...(s?.landing?.demoCtaPlacements || {}) },
    },
    demoAccessDays: s?.demoAccessDays ?? def.demoAccessDays,
    demoReminders: { ...def.demoReminders, ...(s?.demoReminders || {}) },
    renewalReminders: {
      ...def.renewalReminders,
      ...(s?.renewalReminders || {}),
      channels: { ...def.renewalReminders.channels, ...(s?.renewalReminders?.channels || {}) },
    },
    upgradeSuggestions: { ...def.upgradeSuggestions, ...(s?.upgradeSuggestions || {}) },
    defaultPlanId: s?.defaultPlanId,
  };
}

export async function updateSaasSettings(updates: Partial<SaasSettings>) {
  return updatePlatformSettings({ saas: updates as SaasSettings });
}

// =========================================================================
// FEATURE DEFINITIONS
// =========================================================================
export async function listFeatureDefinitions(): Promise<FeatureDefinition[]> {
  const docs = await FeatureDefinitionModel.find({}).sort({ category: 1, displayOrder: 1, _id: 1 }).lean();
  return domMany<FeatureDefinition>(docs as AnyDoc[]);
}

export async function getFeatureDefinition(id: string): Promise<FeatureDefinition | undefined> {
  const d = await FeatureDefinitionModel.findById(id).lean();
  return dom<FeatureDefinition>(d as AnyDoc);
}

export async function createFeatureDefinition(input: Partial<FeatureDefinition>): Promise<FeatureDefinition> {
  const now = nowIso();
  const feat: FeatureDefinition = {
    id: newId('feat'),
    key: (input.key || newId('feat')).trim(),
    name: (input.name || '').trim(),
    description: (input.description || '').trim(),
    category: input.category || 'business_management',
    module: input.module,
    entitlementKey: input.entitlementKey,
    limitKey: input.limitKey,
    implemented: input.implemented !== false,
    active: input.active !== false,
    displayOrder: typeof input.displayOrder === 'number' ? input.displayOrder : 999,
    createdAt: now,
    updatedAt: now,
  };
  await FeatureDefinitionModel.insertMany([doc(feat)], { session: ambientSession() });
  return feat;
}

export async function updateFeatureDefinition(
  id: string,
  updates: Partial<FeatureDefinition>
): Promise<FeatureDefinition | null> {
  const existing = await FeatureDefinitionModel.findById(id).lean();
  if (!existing) return null;
  const prev = dom<FeatureDefinition>(existing as AnyDoc)!;
  const next: FeatureDefinition = {
    ...prev,
    ...updates,
    id: prev.id,
    key: updates.key?.trim() || prev.key,
    name: updates.name?.trim() || prev.name,
    description: updates.description !== undefined ? updates.description.trim() : prev.description,
    updatedAt: nowIso(),
  };
  await FeatureDefinitionModel.replaceOne({ _id: id }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteFeatureDefinition(id: string): Promise<boolean> {
  // Soft approach: refuse hard delete when referenced by plans; caller may deactivate.
  const used = await SubscriptionPlanModel.exists({ 'features.featureId': id });
  if (used) return false;
  const res = await FeatureDefinitionModel.deleteOne({ _id: id }, { session: ambientSession() });
  return res.deletedCount > 0;
}

// =========================================================================
// SUBSCRIPTION PLANS
// =========================================================================
export async function listSubscriptionPlans(opts?: { includeArchived?: boolean; publicOnly?: boolean }) {
  const filter: Record<string, unknown> = {};
  if (!opts?.includeArchived) filter.archived = { $ne: true };
  if (opts?.publicOnly) {
    filter.active = true;
    filter.archived = { $ne: true };
    filter.publiclyVisible = true;
  }
  const docs = await SubscriptionPlanModel.find(filter).sort({ displayOrder: 1, _id: 1 }).lean();
  return domMany<SubscriptionPlan>(docs as AnyDoc[]);
}

export async function getSubscriptionPlan(id: string): Promise<SubscriptionPlan | undefined> {
  const d = await SubscriptionPlanModel.findById(id).lean();
  return dom<SubscriptionPlan>(d as AnyDoc);
}

export async function getSubscriptionPlanByCode(code: string): Promise<SubscriptionPlan | undefined> {
  const d = await SubscriptionPlanModel.findOne({ code: code.trim().toLowerCase() }).lean();
  return dom<SubscriptionPlan>(d as AnyDoc);
}

export async function createSubscriptionPlan(input: Partial<SubscriptionPlan>): Promise<SubscriptionPlan> {
  const now = nowIso();
  const maxOrder = await SubscriptionPlanModel.findOne({}).sort({ displayOrder: -1 }).select('displayOrder').lean();
  const plan: SubscriptionPlan = {
    id: newId('plan'),
    code: slugifyCode(input.code || input.name || 'plan'),
    name: (input.name || '').trim(),
    description: (input.description || '').trim(),
    badge: input.badge?.trim(),
    ctaText: input.ctaText?.trim(),
    recommended: Boolean(input.recommended),
    currency: (input.currency || 'INR').trim().toUpperCase(),
    prices: sanitizePrices(input.prices),
    originalPrices: sanitizePrices(input.originalPrices),
    discountPercent: sanitizeDiscount(input.discountPercent),
    setupFee: sanitizeMoney(input.setupFee),
    freeTrialDays: Math.max(0, Math.min(365, Math.floor(Number(input.freeTrialDays) || 0))),
    customQuote: Boolean(input.customQuote),
    active: input.active !== false,
    archived: false,
    publiclyVisible: input.publiclyVisible !== false,
    showPricingCard: input.showPricingCard !== false,
    displayOrder: typeof input.displayOrder === 'number' ? input.displayOrder : ((maxOrder as { displayOrder?: number } | null)?.displayOrder ?? 0) + 1,
    features: sanitizeFeatureAssignments(input.features),
    createdAt: now,
    updatedAt: now,
  };
  await SubscriptionPlanModel.insertMany([doc(plan)], { session: ambientSession() });
  return plan;
}

export async function updateSubscriptionPlan(
  id: string,
  updates: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan | null> {
  const existing = await SubscriptionPlanModel.findById(id).lean();
  if (!existing) return null;
  const prev = dom<SubscriptionPlan>(existing as AnyDoc)!;
  const next: SubscriptionPlan = {
    ...prev,
    ...updates,
    id: prev.id,
    code: updates.code ? slugifyCode(updates.code) : prev.code,
    name: updates.name?.trim() || prev.name,
    description: updates.description !== undefined ? updates.description.trim() : prev.description,
    prices: updates.prices !== undefined ? sanitizePrices(updates.prices) : prev.prices,
    originalPrices: updates.originalPrices !== undefined ? sanitizePrices(updates.originalPrices) : prev.originalPrices,
    discountPercent: updates.discountPercent !== undefined ? sanitizeDiscount(updates.discountPercent) : prev.discountPercent,
    setupFee: updates.setupFee !== undefined ? sanitizeMoney(updates.setupFee) : prev.setupFee,
    features: updates.features !== undefined ? sanitizeFeatureAssignments(updates.features) : prev.features,
    updatedAt: nowIso(),
  };
  await SubscriptionPlanModel.replaceOne({ _id: id }, doc(next), { session: ambientSession() });
  return next;
}

/** Archive (soft delete) a plan. Hard-deletes only when no vendor references it. */
export async function archiveSubscriptionPlan(id: string): Promise<'archived' | 'deleted' | null> {
  const plan = await getSubscriptionPlan(id);
  if (!plan) return null;
  const referenced = await SubscriptionModel.exists({ planId: id });
  if (referenced) {
    await SubscriptionPlanModel.updateOne({ _id: id }, { $set: { archived: true, active: false, updatedAt: nowIso() } }, { session: ambientSession() });
    return 'archived';
  }
  await SubscriptionPlanModel.deleteOne({ _id: id }, { session: ambientSession() });
  return 'deleted';
}

export async function duplicateSubscriptionPlan(id: string): Promise<SubscriptionPlan | null> {
  const plan = await getSubscriptionPlan(id);
  if (!plan) return null;
  const now = nowIso();
  const copy: SubscriptionPlan = {
    ...plan,
    id: newId('plan'),
    code: `${plan.code}-copy-${Date.now().toString(36)}`,
    name: `${plan.name} (Copy)`,
    recommended: false,
    active: false,
    publiclyVisible: false,
    archived: true,
    displayOrder: plan.displayOrder + 0.5,
    createdAt: now,
    updatedAt: now,
  };
  await SubscriptionPlanModel.insertMany([doc(copy)], { session: ambientSession() });
  return copy;
}

export async function reorderSubscriptionPlans(orderedIds: string[]): Promise<void> {
  await Promise.all(
    orderedIds.map((id, i) =>
      SubscriptionPlanModel.updateOne({ _id: id }, { $set: { displayOrder: i + 1, updatedAt: nowIso() } }, { session: ambientSession() })
    )
  );
}

function slugifyCode(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `plan-${Date.now().toString(36)}`;
}

const PRICE_INTERVALS: BillingInterval[] = ['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time'];

function sanitizePrices(input: unknown): SubscriptionPlan['prices'] {
  const out: SubscriptionPlan['prices'] = {};
  if (!input || typeof input !== 'object') return out;
  for (const key of PRICE_INTERVALS) {
    const v = (input as Record<string, unknown>)[key];
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) out[key] = Math.round(n * 100) / 100;
  }
  return out;
}

function sanitizeMoney(v: unknown): number | undefined {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

function sanitizeDiscount(v: unknown): number | undefined {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(100, Math.round(n));
}

function sanitizeFeatureAssignments(input: unknown): PlanFeatureAssignment[] {
  if (!Array.isArray(input)) return [];
  const out: PlanFeatureAssignment[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const featureId = typeof r.featureId === 'string' ? r.featureId : '';
    if (!featureId) continue;
    const assignment: PlanFeatureAssignment = { featureId, enabled: r.enabled === true };
    if (r.limit === 'unlimited') assignment.limit = 'unlimited';
    else if (typeof r.limit === 'number' && Number.isFinite(r.limit) && r.limit >= 0) {
      assignment.limit = Math.floor(r.limit);
    }
    if (typeof r.description === 'string' && r.description.trim()) assignment.description = r.description.trim().slice(0, 300);
    out.push(assignment);
  }
  return out;
}

// =========================================================================
// PUBLIC PRICING PAYLOAD (only published, non-sensitive data)
// =========================================================================
export async function getPublicPricingPayload() {
  const [saas, plans, features] = await Promise.all([
    getSaasSettings(),
    listSubscriptionPlans({ publicOnly: true }),
    listFeatureDefinitions(),
  ]);
  const hidden = new Set(saas.pricing.hiddenPlanIds || []);
  const showPrices = saas.pricing.showPackagePrices !== false;
  const featureMap = new Map(features.filter((f) => f.active).map((f) => [f.id, f]));

  const visiblePlans = plans
    .filter((p) => p.showPricingCard !== false && !hidden.has(p.id))
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      badge: p.badge,
      ctaText: p.ctaText,
      recommended: p.recommended,
      currency: p.currency,
      // When prices are hidden (Mode B) no numeric pricing leaves the server.
      prices: showPrices ? p.prices : {},
      originalPrices: showPrices ? p.originalPrices : undefined,
      discountPercent: showPrices ? p.discountPercent : undefined,
      setupFee: showPrices ? p.setupFee : undefined,
      freeTrialDays: p.freeTrialDays,
      customQuote: p.customQuote,
      features: (p.features || [])
        .map((a) => {
          const def = featureMap.get(a.featureId);
          if (!def) return null;
          return {
            key: def.key,
            name: def.name,
            description: a.description || def.description,
            category: def.category,
            enabled: a.enabled,
            limit: a.limit,
            implemented: def.implemented,
          };
        })
        .filter(Boolean),
    }));

  return {
    pricing: saas.pricing,
    landing: saas.landing,
    demoAccessDays: saas.demoAccessDays,
    plans: visiblePlans,
  };
}

// =========================================================================
// VENDOR SUBSCRIPTIONS
// =========================================================================
const INTERVAL_DAYS: Record<BillingInterval, number> = {
  monthly: 30,
  quarterly: 91,
  half_yearly: 182,
  annual: 365,
  one_time: 3650,
};

export async function getVendorSubscription(vendorId: string): Promise<VendorSubscription | undefined> {
  const docs = await SubscriptionModel.find({ vendorId }).sort({ createdAt: -1, _id: -1 }).limit(1).lean();
  return dom<VendorSubscription>(docs[0] as AnyDoc | undefined);
}

export async function listVendorSubscriptions() {
  const [subs, vendors] = await Promise.all([
    SubscriptionModel.find({}).sort({ createdAt: -1 }).lean(),
    listVendors(),
  ]);
  const vendorMap = new Map(vendors.map((v) => [v.id, v]));
  const planIds = Array.from(new Set(subs.map((s) => (s as AnyDoc).planId).filter(Boolean))) as string[];
  const plans = await SubscriptionPlanModel.find({ _id: { $in: planIds } }).lean();
  const planMap = new Map(domMany<SubscriptionPlan>(plans as AnyDoc[]).map((p) => [p.id, p]));

  return subs.map((s) => {
    const sub = dom<VendorSubscription>(s as AnyDoc)!;
    const vendor = vendorMap.get(sub.vendorId);
    const plan = sub.planId ? planMap.get(sub.planId) : undefined;
    return {
      ...sub,
      effectiveStatus: effectiveSubscriptionStatus(sub),
      vendorName: vendor?.settings.restaurantName,
      vendorSlug: vendor?.slug,
      vendorStatus: vendor?.status,
      planName: plan?.name,
    };
  });
}

/** Compute the effective status, lazily treating elapsed periods as expired. */
export function effectiveSubscriptionStatus(sub: VendorSubscription, now = Date.now()): SubscriptionStatus {
  if (sub.status === 'trial' || sub.status === 'active') {
    const end = sub.isDemo && sub.demoExpiresAt ? sub.demoExpiresAt : sub.currentPeriodEnd || sub.trialEndsAt;
    if (end && Date.parse(end) < now) return 'expired';
    if (sub.isDemo && sub.demoExpiresAt && Date.parse(sub.demoExpiresAt) < now) return 'expired';
  }
  return sub.status;
}

/** Sweep: mark elapsed active/trial subscriptions as expired + write history. */
export async function expireOverdueSubscriptions(actorId = 'system'): Promise<number> {
  const now = nowIso();
  const candidates = await SubscriptionModel.find({
    status: { $in: ['trial', 'active'] },
    $or: [
      { currentPeriodEnd: { $lt: now } },
      { isDemo: true, demoExpiresAt: { $lt: now } },
      { isTrial: true, trialEndsAt: { $lt: now }, currentPeriodEnd: { $exists: false } },
    ],
  }).lean();
  const notifyDemoExpiry = (await getSaasSettings()).demoReminders.enabledExpiry;
  let count = 0;
  for (const c of candidates) {
    const sub = dom<VendorSubscription>(c as AnyDoc)!;
    // Only expire when the relevant end date actually passed.
    const end = sub.isDemo && sub.demoExpiresAt ? sub.demoExpiresAt : sub.currentPeriodEnd || (sub.isTrial ? sub.trialEndsAt : undefined);
    if (!end || Date.parse(end) >= Date.now()) continue;
    await SubscriptionModel.updateOne({ _id: sub.id }, { $set: { status: 'expired', updatedAt: now } }, { session: ambientSession() });
    await recordSubscriptionHistory({
      vendorId: sub.vendorId,
      action: 'expired',
      fromPlanId: sub.planId,
      actorId,
      notes: `Subscription period ended${sub.isDemo ? ' (demo access expired)' : ''}`,
    });
    if (sub.isDemo && notifyDemoExpiry) {
      await queueSaasNotification({
        kind: 'demo_expired',
        vendorId: sub.vendorId,
        subscriptionId: sub.id,
        dedupeBase: `demo:${sub.id}:${sub.demoExpiresAt}:expired`,
        scheduledFor: now,
        payload: { planId: sub.planId, demoExpiresAt: sub.demoExpiresAt },
      });
    }
    invalidateEntitlementsCache(sub.vendorId);
    count += 1;
  }
  return count;
}

export async function recordSubscriptionHistory(entry: {
  vendorId: string;
  action: string;
  fromPlanId?: string;
  toPlanId?: string;
  actorId?: string;
  notes?: string;
}): Promise<void> {
  const hist: SubscriptionHistoryEntry = {
    id: newId('subhist'),
    vendorId: entry.vendorId,
    action: entry.action,
    fromPlanId: entry.fromPlanId,
    toPlanId: entry.toPlanId,
    actorId: entry.actorId,
    notes: entry.notes,
    createdAt: nowIso(),
  };
  await SubscriptionHistoryModel.insertMany([doc(hist)], { session: ambientSession() });
}

export async function listSubscriptionHistory(vendorId?: string, limit = 100): Promise<SubscriptionHistoryEntry[]> {
  const filter = vendorId ? { vendorId } : {};
  const docs = await SubscriptionHistoryModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return domMany<SubscriptionHistoryEntry>(docs as AnyDoc[]);
}

/** Admin-only correction of a history entry's notes. Audit fields are immutable. */
export async function updateSubscriptionHistoryNotes(id: string, notes: string): Promise<SubscriptionHistoryEntry | null> {
  const res = await SubscriptionHistoryModel.findOneAndUpdate(
    { _id: id },
    { $set: { notes } },
    { returnDocument: 'after' }
  ).lean();
  return res ? (dom<SubscriptionHistoryEntry>(res as AnyDoc) ?? null) : null;
}

export async function deleteSubscriptionHistoryEntry(id: string): Promise<boolean> {
  const res = await SubscriptionHistoryModel.deleteOne({ _id: id });
  return res.deletedCount > 0;
}

export interface AssignSubscriptionInput {
  planId?: string;
  billingInterval?: BillingInterval;
  status?: SubscriptionStatus;
  isTrial?: boolean;
  isDemo?: boolean;
  demoAccessDays?: number;
  periodDays?: number;
  currentPeriodEnd?: string;
  paymentStatus?: VendorSubscription['paymentStatus'];
  adminNotes?: string;
  limitOverrides?: Record<string, number | 'unlimited'>;
  featureOverrides?: Record<string, { enabled?: boolean; limit?: number | 'unlimited' }>;
  /** Recurring per-interval charge in integer paise (Module 9.8). Defaults to plan interval price. */
  recurringAmountPaise?: number;
}

/** Create a new subscription record for a vendor (latest wins for entitlements). */
export async function assignSubscription(
  vendorId: string,
  input: AssignSubscriptionInput,
  actorId?: string
): Promise<VendorSubscription> {
  const now = nowIso();
  const prev = await getVendorSubscription(vendorId);
  const plan = input.planId ? await getSubscriptionPlan(input.planId) : undefined;
  const interval = input.billingInterval || 'monthly';
  const days = input.periodDays ?? INTERVAL_DAYS[interval] ?? 30;
  const start = new Date();
  const end = input.currentPeriodEnd
    ? new Date(input.currentPeriodEnd)
    : new Date(start.getTime() + days * 86400_000);

  const isTrial = input.isTrial ?? Boolean(plan?.freeTrialDays && !input.planId);
  const trialEnd = isTrial && plan?.freeTrialDays
    ? new Date(start.getTime() + plan.freeTrialDays * 86400_000).toISOString()
    : undefined;

  const sub: VendorSubscription = {
    id: newId('sub'),
    vendorId,
    planId: plan?.id,
    planCode: plan?.code,
    status: input.status || (isTrial ? 'trial' : 'active'),
    billingInterval: interval,
    paymentStatus: input.paymentStatus || (isTrial ? 'trial' : 'manual'),
    isTrial,
    isDemo: Boolean(input.isDemo),
    demoExpiresAt: input.isDemo
      ? new Date(start.getTime() + (input.demoAccessDays ?? 14) * 86400_000).toISOString()
      : undefined,
    trialEndsAt: trialEnd,
    currentPeriodStart: start.toISOString(),
    currentPeriodEnd: end.toISOString(),
    limitOverrides: input.limitOverrides,
    featureOverrides: input.featureOverrides,
    recurringAmountPaise:
      input.recurringAmountPaise ??
      (plan?.prices?.[interval as keyof NonNullable<typeof plan>['prices']]
        ? Math.round(plan.prices[interval as keyof NonNullable<typeof plan>['prices']]! * 100)
        : undefined),
    adminNotes: input.adminNotes,
    assignedBy: actorId,
    createdAt: now,
    updatedAt: now,
  };
  await SubscriptionModel.insertMany([doc(sub)], { session: ambientSession() });
  await recordSubscriptionHistory({
    vendorId,
    action: prev ? 'plan_changed' : 'created',
    fromPlanId: prev?.planId,
    toPlanId: plan?.id,
    actorId,
    notes: input.adminNotes,
  });
  invalidateEntitlementsCache(vendorId);
  return sub;
}

export async function updateSubscription(
  subscriptionId: string,
  updates: Partial<VendorSubscription>,
  actorId?: string
): Promise<VendorSubscription | null> {
  const existing = await SubscriptionModel.findById(subscriptionId).lean();
  if (!existing) return null;
  const prev = dom<VendorSubscription>(existing as AnyDoc)!;
  const next: VendorSubscription = { ...prev, ...updates, id: prev.id, updatedAt: nowIso() };
  await SubscriptionModel.replaceOne({ _id: subscriptionId }, doc(next), { session: ambientSession() });
  const actionMap: Record<string, string> = {
    active: 'activated',
    suspended: 'suspended',
    cancelled: 'cancelled',
    expired: 'expired',
    trial: 'created',
  };
  if (updates.status && updates.status !== prev.status) {
    await recordSubscriptionHistory({
      vendorId: prev.vendorId,
      action: actionMap[updates.status] || updates.status,
      fromPlanId: prev.planId,
      toPlanId: next.planId,
      actorId,
      notes: updates.adminNotes,
    });
  } else if (updates.planId && updates.planId !== prev.planId) {
    await recordSubscriptionHistory({
      vendorId: prev.vendorId,
      action: 'plan_changed',
      fromPlanId: prev.planId,
      toPlanId: next.planId,
      actorId,
      notes: updates.adminNotes,
    });
  }
  invalidateEntitlementsCache(prev.vendorId);
  return next;
}

export async function extendSubscription(subscriptionId: string, days: number, actorId?: string): Promise<VendorSubscription | null> {
  const sub = await SubscriptionModel.findById(subscriptionId).lean();
  if (!sub) return null;
  const prev = dom<VendorSubscription>(sub as AnyDoc)!;
  const base = prev.currentPeriodEnd && Date.parse(prev.currentPeriodEnd) > Date.now()
    ? Date.parse(prev.currentPeriodEnd)
    : Date.now();
  const nextEnd = new Date(base + days * 86400_000).toISOString();
  // Demo subscriptions are governed by demoExpiresAt, not currentPeriodEnd.
  const demoBase = prev.isDemo && prev.demoExpiresAt
    ? Math.max(Date.parse(prev.demoExpiresAt), Date.now())
    : 0;
  const next: VendorSubscription = {
    ...prev,
    currentPeriodEnd: nextEnd,
    demoExpiresAt: prev.isDemo ? new Date(demoBase + days * 86400_000).toISOString() : prev.demoExpiresAt,
    status: prev.status === 'expired' || prev.status === 'suspended' ? (prev.isDemo ? 'trial' : 'active') : prev.status,
    updatedAt: nowIso(),
  };
  await SubscriptionModel.replaceOne({ _id: subscriptionId }, doc(next), { session: ambientSession() });
  await recordSubscriptionHistory({
    vendorId: prev.vendorId,
    action: 'extended',
    fromPlanId: prev.planId,
    actorId,
    notes: `Extended by ${days} day(s) → ${nextEnd}`,
  });
  invalidateEntitlementsCache(prev.vendorId);
  return next;
}

// =========================================================================
// ENTITLEMENT RESOLUTION & LIMITS
// =========================================================================
// Short-lived cache to avoid 2 extra queries on every authed vendor request.
const entitlementsCache = new Map<string, { at: number; value: EffectiveEntitlements }>();
const ENT_CACHE_TTL = 30_000;

export function invalidateEntitlementsCache(vendorId?: string): void {
  if (vendorId) entitlementsCache.delete(vendorId);
  else entitlementsCache.clear();
}

/**
 * Resolve what a vendor is actually allowed to do.
 *  - No subscription record → 'grandfathered' legacy full access.
 *  - Active/trial subscription → plan features gate modules, limits and flags.
 *  - Expired/suspended/cancelled → 'restricted' (overview + settings only).
 */
export async function resolveEffectiveEntitlements(vendor: Vendor): Promise<EffectiveEntitlements> {
  const cached = entitlementsCache.get(vendor.id);
  if (cached && Date.now() - cached.at < ENT_CACHE_TTL) return cached.value;

  const sub = await getVendorSubscription(vendor.id);
  let result: EffectiveEntitlements;

  if (!sub) {
    if (vendor.requiresSubscription) {
      // New SaaS-managed vendor with no subscription: restricted, never
      // grandfathered. Overview + settings stay reachable so the vendor can
      // see billing state and contact sales.
      const baseModules = allModulesEnabled();
      for (const k of Object.keys(baseModules) as SidebarModuleKey[]) baseModules[k] = false;
      baseModules.overview = true;
      baseModules.settings = true;
      result = {
        mode: 'restricted',
        status: 'none',
        isTrial: false,
        isDemo: false,
        sidebarModules: baseModules,
        alertChannels: { whatsapp: false, email: false },
        limits: {},
        features: {},
      };
    } else {
      result = {
        mode: 'grandfathered',
        status: 'none',
        isTrial: false,
        isDemo: false,
        // Admin/vendor-level sidebar toggles still apply for legacy vendors.
        sidebarModules: { ...allModulesEnabled(), ...vendor.entitlements.sidebarModules },
        alertChannels: {
          whatsapp: vendor.entitlements.whatsappAlerts !== false,
          email: vendor.entitlements.emailAlerts !== false,
        },
        limits: {},
        features: {},
      };
    }
  } else {
    const status = effectiveSubscriptionStatus(sub);
    const baseModules = allModulesEnabled();
    for (const k of Object.keys(baseModules) as SidebarModuleKey[]) baseModules[k] = false;
    baseModules.overview = true;
    baseModules.settings = true;

    if (status === 'expired' || status === 'suspended' || status === 'cancelled') {
      result = {
        mode: 'restricted',
        planId: sub.planId,
        status,
        isTrial: sub.isTrial,
        isDemo: Boolean(sub.isDemo),
        sidebarModules: baseModules,
        alertChannels: { whatsapp: false, email: false },
        limits: {},
        features: {},
      };
    } else {
      const plan = sub.planId ? await getSubscriptionPlan(sub.planId) : undefined;
      const features = await listFeatureDefinitions();
      const assignments = new Map((plan?.features || []).map((a) => [a.featureId, a]));
      const sidebarModules = { ...baseModules };
      const limits: Record<string, number | 'unlimited'> = {};
      const featureMap: EffectiveEntitlements['features'] = {};
      let whatsapp = false;
      let email = false;

      for (const def of features) {
        if (!def.active) continue;
        const a = assignments.get(def.id);
        // Subscription-level feature overrides (accepted quotations) merge
        // over the plan assignment so enabled/limit reflect the override.
        const ov = sub.featureOverrides?.[def.key];
        const enabled = ov?.enabled ?? a?.enabled === true;
        const effLimit = ov?.limit !== undefined ? ov.limit : a?.limit;
        featureMap[def.key] = { enabled, limit: effLimit, description: a?.description };
        if (!enabled) continue;
        if (def.module) {
          // Plan enables it AND the admin/vendor-level toggle must also allow it.
          sidebarModules[def.module] = vendor.entitlements.sidebarModules[def.module] !== false;
        }
        if (def.entitlementKey === 'whatsappAlerts') whatsapp = true;
        if (def.entitlementKey === 'emailAlerts') email = true;
        if (def.limitKey && effLimit !== undefined) {
          limits[def.limitKey] = effLimit;
        } else if (def.limitKey && enabled) {
          limits[def.limitKey] = 'unlimited';
        }
      }
      // Apply subscription-level overrides.
      if (sub.limitOverrides) {
        for (const [k, v] of Object.entries(sub.limitOverrides)) limits[k] = v;
      }
      // Feature overrides for keys not present in the catalog still surface
      // in the feature map (e.g. custom/unknown keys are ignored by modules).
      if (sub.featureOverrides) {
        for (const [k, ov2] of Object.entries(sub.featureOverrides)) {
          if (!featureMap[k]) {
            featureMap[k] = { enabled: ov2.enabled === true, limit: ov2.limit, description: undefined };
          }
        }
      }
      const daysRemaining = sub.isDemo && sub.demoExpiresAt
        ? Math.max(0, Math.ceil((Date.parse(sub.demoExpiresAt) - Date.now()) / 86400_000))
        : sub.currentPeriodEnd
          ? Math.max(0, Math.ceil((Date.parse(sub.currentPeriodEnd) - Date.now()) / 86400_000))
          : undefined;
      result = {
        mode: 'plan',
        planId: plan?.id || sub.planId,
        planName: plan?.name,
        status,
        daysRemaining,
        isTrial: sub.isTrial || status === 'trial',
        isDemo: Boolean(sub.isDemo),
        sidebarModules,
        alertChannels: {
          whatsapp: whatsapp && vendor.entitlements.whatsappAlerts !== false,
          email: email && vendor.entitlements.emailAlerts !== false,
        },
        limits,
        features: featureMap,
      };
    }
  }

  entitlementsCache.set(vendor.id, { at: Date.now(), value: result });
  return result;
}

/** Effective sidebar modules for auth middleware (cached resolution). */
export async function getEffectiveSidebarModules(vendor: Vendor): Promise<Record<SidebarModuleKey, boolean>> {
  const eff = await resolveEffectiveEntitlements(vendor);
  return eff.sidebarModules;
}

export function isFeatureEnabled(eff: EffectiveEntitlements, featureKey: string): boolean {
  if (eff.mode === 'grandfathered') return true;
  if (eff.mode === 'restricted') return false;
  return eff.features[featureKey]?.enabled === true;
}

export function getLimit(eff: EffectiveEntitlements, limitKey: string): number | 'unlimited' | undefined {
  if (eff.mode === 'grandfathered') return 'unlimited';
  const v = eff.limits[limitKey];
  if (v === undefined) return 0; // plan mode: unlisted limits are not granted
  return v;
}

async function countUsage(vendorId: string, limitKey: string): Promise<number> {
  switch (limitKey) {
    case 'tables':
      return TableModel.countDocuments({ vendorId });
    case 'staff_users':
      return UserModel.countDocuments({ vendorId, role: 'staff' });
    case 'menu_items':
      return MenuItemModel.countDocuments({ vendorId });
    case 'branches':
    case 'restaurants':
      return 1;
    default:
      return 0;
  }
}

export interface LimitCheck {
  allowed: boolean;
  used: number;
  limit: number | 'unlimited';
  limitKey: string;
}

/** Check whether a vendor can add `additional` more of `limitKey`. */
export async function checkPlanLimit(vendor: Vendor, limitKey: string, additional = 1): Promise<LimitCheck> {
  const eff = await resolveEffectiveEntitlements(vendor);
  const limit = getLimit(eff, limitKey);
  if (limit === 'unlimited') return { allowed: true, used: 0, limit, limitKey };
  const numeric = typeof limit === 'number' ? limit : 0;
  const used = await countUsage(vendor.id, limitKey);
  return { allowed: used + additional <= numeric, used, limit: numeric, limitKey };
}

/** Usage summary for admin/vendor dashboards. */
export async function getVendorUsageSummary(vendorId: string) {
  const [tables, staffUsers, menuItems] = await Promise.all([
    TableModel.countDocuments({ vendorId }),
    UserModel.countDocuments({ vendorId, role: 'staff' }),
    MenuItemModel.countDocuments({ vendorId }),
  ]);
  return { tables, staff_users: staffUsers, menu_items: menuItems, branches: 1, restaurants: 1 };
}

// =========================================================================
// PLATFORM ADMIN DIRECTORY (for enquiry assignment)
// =========================================================================
export async function listPlatformAdmins(): Promise<{ id: string; name: string; username?: string; email?: string }[]> {
  const docs = await UserModel.find({ scope: 'platform', role: 'super_admin', active: { $ne: false } })
    .sort({ name: 1 })
    .lean();
  return docs.map((d) => {
    const u = d as AnyDoc;
    return { id: u._id as string, name: (u.name as string) || '', username: u.username as string | undefined, email: u.email as string | undefined };
  });
}

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  return Boolean(await UserModel.exists({ _id: userId, scope: 'platform', role: 'super_admin', active: { $ne: false } }));
}

// =========================================================================
// DEFAULT PLAN FOR NEW VENDORS
// =========================================================================
/**
 * Assign the configured default plan (from saas settings) as a trial to a
 * newly created vendor. No-op when no default plan is configured.
 */
export async function assignDefaultPlanToVendor(vendorId: string, actorId?: string): Promise<VendorSubscription | null> {
  const saas = await getSaasSettings();
  if (!saas.defaultPlanId) return null;
  const plan = await getSubscriptionPlan(saas.defaultPlanId);
  if (!plan || plan.archived) return null;
  return assignSubscription(vendorId, {
    planId: plan.id,
    billingInterval: 'monthly',
    status: 'trial',
    isTrial: true,
    paymentStatus: 'trial',
    adminNotes: 'Auto-assigned default plan on vendor creation',
  }, actorId);
}

// =========================================================================
// PERSISTENT RATE LIMITING (MongoDB-backed — works across serverless instances)
// =========================================================================
/**
 * Sliding-window rate limiter shared via the `rateLimits` collection.
 * Returns true when the request is allowed.
 */
export async function checkPersistentRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  const id = `${bucket}:${key}`.slice(0, 200);
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs);
  try {
    // MongoDB rejects $pull and $push on the same array path in one update,
    // so expired hits are pruned first, then the new hit is appended.
    await RateLimitModel.updateOne(
      { _id: id },
      { $pull: { hits: { $lt: cutoff } } },
      { upsert: true, session: ambientSession() }
    );
    const doc = await RateLimitModel.findOneAndUpdate(
      { _id: id },
      {
        $push: { hits: now },
        $set: { expiresAt: new Date(now.getTime() + windowMs * 2) },
      },
      { upsert: true, new: true, session: ambientSession(), setDefaultsOnInsert: true }
    ).lean();
    const hits = ((doc as AnyDoc | null)?.hits as Date[] | undefined) || [];
    return hits.length <= limit;
  } catch (err) {
    // Fail open on DB errors rather than blocking legitimate enquiries,
    // but log so ops can spot a degraded limiter.
    console.error('Rate limit check failed (allowing request):', (err as Error).message);
    return true;
  }
}

// =========================================================================
// DEMO ENQUIRIES
// =========================================================================
export interface DemoEnquiryInput {
  name: string;
  restaurantName: string;
  phone: string;
  email: string;
  restaurantType?: string;
  tableCount?: number;
  city?: string;
  preferredDemoDate?: string;
  preferredContactMethod?: 'phone' | 'email' | 'whatsapp';
  currentSystem?: string;
  selectedPlanId?: string;
  message?: string;
  source?: string;
  leadSource?: LeadSource;
  priority?: 'low' | 'normal' | 'high';
  adminNotes?: string;
}

const LEAD_SOURCE_VALUES: LeadSource[] = ['website', 'phone', 'whatsapp', 'referral', 'social_media', 'other'];

export function isValidLeadSource(s: string): s is LeadSource {
  return (LEAD_SOURCE_VALUES as string[]).includes(s);
}

const ENQ_STATUSES: DemoEnquiryStatus[] = [
  'new', 'contacted', 'demo_scheduled', 'demo_completed', 'converted', 'not_interested', 'rejected',
];

export function isValidEnquiryStatus(s: string): s is DemoEnquiryStatus {
  return (ENQ_STATUSES as string[]).includes(s);
}

/**
 * Returns the created enquiry, or null when a recent duplicate exists.
 * `opts.manual` is used for Super-Admin-created leads: the public 24h dedupe
 * window is bypassed (admin intent is explicit) while `source` defaults to
 * 'manual_entry' and the structured `leadSource` channel is recorded.
 */
export async function createDemoEnquiry(
  input: DemoEnquiryInput,
  opts?: { manual?: boolean; actorId?: string }
): Promise<DemoEnquiry | null> {
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (!opts?.manual) {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const dup = await DemoEnquiryModel.findOne({
      createdAt: { $gte: since },
      $or: [{ email }, { phone }],
    }).lean();
    if (dup) return null;
  }

  const now = nowIso();
  const enquiry: DemoEnquiry = {
    id: newId('enq'),
    name: input.name.trim(),
    restaurantName: input.restaurantName.trim(),
    phone,
    email,
    restaurantType: input.restaurantType?.trim() || undefined,
    tableCount: Number.isFinite(Number(input.tableCount)) ? Math.floor(Number(input.tableCount)) : undefined,
    city: input.city?.trim() || undefined,
    preferredDemoDate: input.preferredDemoDate?.trim() || undefined,
    preferredContactMethod: input.preferredContactMethod,
    currentSystem: input.currentSystem?.trim() || undefined,
    selectedPlanId: input.selectedPlanId || undefined,
    message: input.message?.trim().slice(0, 2000) || undefined,
    status: 'new',
    priority: input.priority && ['low', 'normal', 'high'].includes(input.priority) ? input.priority : 'normal',
    adminNotes: input.adminNotes?.trim().slice(0, 4000) || undefined,
    leadSource: input.leadSource,
    statusHistory: [{ status: 'new', at: now, by: opts?.manual ? opts.actorId : undefined, note: opts?.manual ? 'Manually created lead' : undefined }],
    source: (input.source || (opts?.manual ? 'manual_entry' : 'landing_page')).slice(0, 60),
    createdAt: now,
    updatedAt: now,
  };
  await DemoEnquiryModel.insertMany([doc(enquiry)], { session: ambientSession() });
  return enquiry;
}

export interface EnquiryListQuery {
  status?: string;
  leadSource?: string;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function listDemoEnquiries(query: EnquiryListQuery) {
  const filter: Record<string, unknown> = {};
  if (query.status && isValidEnquiryStatus(query.status)) filter.status = query.status;
  if (query.leadSource && isValidLeadSource(query.leadSource)) filter.leadSource = query.leadSource;
  if (query.from || query.to) {
    filter.createdAt = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }
  if (query.q?.trim()) {
    const rx = new RegExp(escapeRegExp(query.q.trim()), 'i');
    filter.$or = [{ name: rx }, { restaurantName: rx }, { phone: rx }, { email: rx }, { city: rx }];
  }
  const page = Math.max(1, Math.floor(query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(query.pageSize || 20)));
  const [docs, total] = await Promise.all([
    DemoEnquiryModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    DemoEnquiryModel.countDocuments(filter),
  ]);
  return { enquiries: domMany<DemoEnquiry>(docs as AnyDoc[]), total, page, pageSize };
}

export async function getDemoEnquiry(id: string): Promise<DemoEnquiry | undefined> {
  const d = await DemoEnquiryModel.findById(id).lean();
  return dom<DemoEnquiry>(d as AnyDoc);
}

export async function updateDemoEnquiry(
  id: string,
  updates: Partial<DemoEnquiry> & { statusNote?: string },
  actorId?: string
): Promise<DemoEnquiry | null> {
  const existing = await DemoEnquiryModel.findById(id).lean();
  if (!existing) return null;
  const prev = dom<DemoEnquiry>(existing as AnyDoc)!;
  const now = nowIso();
  const history = [...(prev.statusHistory || [])];
  if (updates.status && updates.status !== prev.status) {
    history.push({ status: updates.status, at: now, by: actorId, note: updates.statusNote });
  }
  const next: DemoEnquiry = {
    ...prev,
    ...updates,
    statusHistory: history,
    id: prev.id,
    status: updates.status && isValidEnquiryStatus(updates.status) ? updates.status : prev.status,
    updatedAt: now,
  };
  delete (next as unknown as Record<string, unknown>).statusNote;
  await DemoEnquiryModel.replaceOne({ _id: id }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteDemoEnquiry(id: string): Promise<boolean> {
  const res = await DemoEnquiryModel.deleteOne({ _id: id }, { session: ambientSession() });
  return res.deletedCount > 0;
}

export async function getDemoEnquiryStats() {
  const grouped = await DemoEnquiryModel.aggregate<{ _id: string; n: number }>([
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  const counts: Record<string, number> = {};
  let total = 0;
  for (const g of grouped) {
    counts[g._id] = g.n;
    total += g.n;
  }
  const newCount = counts.new || 0;
  const scheduled = counts.demo_scheduled || 0;
  const completed = counts.demo_completed || 0;
  const converted = counts.converted || 0;
  const contactedDemos = scheduled + completed + converted;
  return {
    total,
    new: newCount,
    contacted: counts.contacted || 0,
    demoScheduled: scheduled,
    demoCompleted: completed,
    converted,
    notInterested: counts.not_interested || 0,
    rejected: counts.rejected || 0,
    conversionRate: contactedDemos > 0 ? Math.round((converted / contactedDemos) * 1000) / 10 : 0,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// =========================================================================
// DEMO ACCOUNT PROVISIONING
// =========================================================================
/**
 * Provision a temporary demo vendor account from an enquiry.
 * Caller supplies credentials + vendor factory pieces; this module owns
 * subscription/enquiry bookkeeping only.
 */
export async function markEnquiryDemoProvisioned(enquiryId: string, vendorId: string, actorId?: string): Promise<void> {
  await DemoEnquiryModel.updateOne(
    { _id: enquiryId },
    {
      $set: {
        demoVendorId: vendorId,
        status: 'demo_scheduled',
        updatedAt: nowIso(),
      },
      $push: { statusHistory: { status: 'demo_scheduled', at: nowIso(), by: actorId, note: 'Demo account provisioned' } },
    },
    { session: ambientSession() }
  );
}

export async function markEnquiryConverted(
  enquiryId: string,
  vendorId: string,
  actorId?: string,
  subscriptionId?: string
): Promise<void> {
  const now = nowIso();
  await DemoEnquiryModel.updateOne(
    { _id: enquiryId },
    {
      $set: {
        status: 'converted',
        updatedAt: now,
        demoVendorId: vendorId,
        convertedSubscriptionId: subscriptionId,
        convertedAt: now,
      },
      $push: { statusHistory: { status: 'converted', at: now, by: actorId, note: 'Converted to paid subscription' } },
    },
    { session: ambientSession() }
  );
}

/** True when the lead has already been converted to a customer account. */
export function isLeadConverted(enquiry: DemoEnquiry): boolean {
  return (
    enquiry.status === 'converted' ||
    Boolean(enquiry.demoVendorId) ||
    Boolean(enquiry.convertedSubscriptionId)
  );
}

/**
 * Lead funnel statistics: pipeline counts by status plus acquisition-source
 * breakdown. Powers the Phase 9.1 lead view and the Phase 10 dashboard.
 */
export async function getLeadStats() {
  const [byStatus, bySource] = await Promise.all([
    DemoEnquiryModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    DemoEnquiryModel.aggregate<{ _id: string; n: number }>([
      { $group: { _id: { $ifNull: ['$leadSource', 'unknown'] }, n: { $sum: 1 } } },
    ]),
  ]);
  const statusCounts: Record<string, number> = {};
  let total = 0;
  for (const g of byStatus) {
    statusCounts[g._id] = g.n;
    total += g.n;
  }
  const sourceCounts: Record<string, number> = {};
  for (const g of bySource) sourceCounts[g._id] = g.n;
  const converted = statusCounts.converted || 0;
  const demos = (statusCounts.demo_scheduled || 0) + (statusCounts.demo_completed || 0) + converted;
  return {
    total,
    byStatus: statusCounts,
    bySource: sourceCounts,
    converted,
    demoAccounts: demos,
    conversionRate: demos > 0 ? Math.round((converted / demos) * 1000) / 10 : 0,
  };
}

/**
 * Cancel any live demo subscriptions for a vendor when it converts to a paid
 * plan. Prevents ghost demo records from continuing to trigger expiry
 * reminders after conversion. Returns the number cancelled.
 */
export async function supersedeDemoSubscriptions(
  vendorId: string,
  actorId?: string,
  notes?: string
): Promise<number> {
  const now = nowIso();
  const res = await SubscriptionModel.updateMany(
    { vendorId, isDemo: true, status: { $in: ['trial', 'active'] } },
    { $set: { status: 'cancelled', updatedAt: now } },
    { session: ambientSession() }
  );
  if (res.modifiedCount > 0) {
    await recordSubscriptionHistory({
      vendorId,
      action: 'converted',
      actorId,
      notes: notes || 'Demo subscription superseded by paid plan',
    });
    invalidateEntitlementsCache(vendorId);
  }
  return res.modifiedCount;
}

// =========================================================================
// SAAS NOTIFICATIONS & DEMO EXPIRY MANAGEMENT (Module 9.2)
// =========================================================================

export interface QueueSaasNotificationInput {
  kind: string;
  vendorId?: string;
  subscriptionId?: string;
  enquiryId?: string;
  /** Stable identity for the logical notification — dedupeKey = base + channel. */
  dedupeBase: string;
  scheduledFor?: string;
  payload?: Record<string, unknown>;
  /** Restrict delivery tracking to these channels (default: all three). */
  channels?: SaasNotification['channel'][];
}

/**
 * Persist notification records for the requested channels.
 * - in_app: recorded as 'sent' (the record itself is the delivery — visible in UI).
 * - email/whatsapp: recorded as 'skipped' with an explicit reason until real
 *   providers are integrated — never falsely marked delivered.
 * Idempotent via the unique dedupeKey index: repeat calls are no-ops.
 */
export async function queueSaasNotification(input: QueueSaasNotificationInput): Promise<number> {
  const now = nowIso();
  const scheduledFor = input.scheduledFor || now;
  const wanted = new Set(input.channels ?? ['in_app', 'email', 'whatsapp']);
  const allChannels: Array<{ channel: SaasNotification['channel']; status: SaasNotification['status']; reason?: string }> = [
    { channel: 'in_app', status: 'sent' },
    { channel: 'email', status: 'skipped', reason: 'email_provider_not_configured' },
    { channel: 'whatsapp', status: 'skipped', reason: 'whatsapp_provider_not_configured' },
  ];
  const channels = allChannels.filter((c) => wanted.has(c.channel));
  let created = 0;
  for (const c of channels) {
    const doc: AnyDoc = {
      _id: newId('sntf'),
      kind: input.kind,
      vendorId: input.vendorId,
      subscriptionId: input.subscriptionId,
      enquiryId: input.enquiryId,
      channel: c.channel,
      status: c.status,
      reason: c.reason,
      dedupeKey: `${input.dedupeBase}:${c.channel}`,
      scheduledFor,
      sentAt: c.status === 'sent' ? now : undefined,
      payload: input.payload,
      createdAt: now,
    };
    try {
      await SaasNotificationModel.create([doc], { session: ambientSession() });
      created += 1;
    } catch (err) {
      // Duplicate dedupeKey → notification already queued/sent; safe to skip.
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }
  return created;
}

export async function listSaasNotifications(query: {
  kind?: string;
  vendorId?: string;
  channel?: string;
  status?: string;
  limit?: number;
}): Promise<SaasNotification[]> {
  const filter: AnyDoc = {};
  if (query.kind) filter.kind = query.kind;
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.channel) filter.channel = query.channel;
  if (query.status) filter.status = query.status;
  const docs = await SaasNotificationModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(Math.max(query.limit || 100, 1), 500))
    .lean();
  return domMany<SaasNotification>(docs as AnyDoc[]);
}

/**
 * Scan live demo subscriptions and queue the configured expiry reminders
 * (3-day, 1-day). Idempotent: dedupeKey embeds the subscription id AND its
 * current demoExpiresAt, so a repeated run — or an extended demo — never
 * double-sends, while a genuinely new expiry window re-notifies correctly.
 */
export async function processDemoExpiryReminders(now = new Date()): Promise<{ scanned: number; queued: number }> {
  const reminders = (await getSaasSettings()).demoReminders;
  if (!reminders.enabled3d && !reminders.enabled1d) return { scanned: 0, queued: 0 };

  const docs = await SubscriptionModel.find({
    isDemo: true,
    status: { $in: ['trial', 'active'] },
    demoExpiresAt: { $exists: true, $nin: [null, ''] },
  }).lean();

  let queued = 0;
  for (const c of docs) {
    const sub = dom<VendorSubscription>(c as AnyDoc)!;
    const expMs = Date.parse(sub.demoExpiresAt || '');
    if (!Number.isFinite(expMs)) continue;
    const msLeft = expMs - now.getTime();
    if (msLeft <= 0) continue; // already due — handled by expireOverdueSubscriptions
    const daysLeft = Math.ceil(msLeft / 86400_000);
    const vendor = await getVendorById(sub.vendorId);
    const base = `demo:${sub.id}:${sub.demoExpiresAt}`;
    const payload = {
      restaurantName: vendor?.settings.restaurantName,
      vendorSlug: vendor?.slug,
      planId: sub.planId,
      expiresAt: sub.demoExpiresAt,
      daysRemaining: daysLeft,
    };
    if (daysLeft <= 3 && reminders.enabled3d) {
      queued += await queueSaasNotification({
        kind: 'demo_expiry_reminder',
        vendorId: sub.vendorId,
        subscriptionId: sub.id,
        dedupeBase: `${base}:d3`,
        scheduledFor: new Date(expMs - 3 * 86400_000).toISOString(),
        payload: { ...payload, reminderDays: 3 },
      });
    }
    if (daysLeft <= 1 && reminders.enabled1d) {
      queued += await queueSaasNotification({
        kind: 'demo_expiry_reminder',
        vendorId: sub.vendorId,
        subscriptionId: sub.id,
        dedupeBase: `${base}:d1`,
        scheduledFor: new Date(expMs - 1 * 86400_000).toISOString(),
        payload: { ...payload, reminderDays: 1 },
      });
    }
  }
  return { scanned: docs.length, queued };
}

/**
 * Scan paid/trial subscriptions and queue renewal reminders at the configured
 * intervals (7d / 3d / 1d / expiry day). Runs BEFORE the expiry sweep in the
 * scheduled job so subscriptions ending today still get their expiry notice.
 *
 * Idempotency: dedupeKey embeds subscription id + period end + window + channel,
 * so a renewed/extended period (new currentPeriodEnd) produces a fresh set of
 * reminders while the old period's records remain as audit history only.
 * Demo subscriptions are excluded (handled by demo expiry reminders);
 * cancelled/expired statuses are excluded by the status filter; vendors without
 * a subscription record are never touched.
 */
export async function processRenewalReminders(now = new Date()): Promise<{ scanned: number; queued: number }> {
  const cfg = (await getSaasSettings()).renewalReminders;
  if (!cfg.enabled) return { scanned: 0, queued: 0 };
  const channels: SaasNotification['channel'][] = [
    ...(cfg.channels.inApp ? (['in_app'] as const) : []),
    ...(cfg.channels.email ? (['email'] as const) : []),
    ...(cfg.channels.whatsapp ? (['whatsapp'] as const) : []),
  ];
  if (channels.length === 0) return { scanned: 0, queued: 0 };

  const docs = await SubscriptionModel.find({
    status: { $in: ['trial', 'active'] },
    isDemo: { $ne: true },
    $or: [
      { currentPeriodEnd: { $exists: true, $nin: [null, ''] } },
      { isTrial: true, trialEndsAt: { $exists: true, $nin: [null, ''] } },
    ],
  }).lean();
  if (docs.length === 0) return { scanned: 0, queued: 0 };

  const subs = docs.map((c) => dom<VendorSubscription>(c as AnyDoc)!);
  const vendorIds = [...new Set(subs.map((s) => s.vendorId))];
  const planIds = [...new Set(subs.map((s) => s.planId).filter(Boolean))] as string[];
  const [vendors, plans] = await Promise.all([
    VendorModel.find({ _id: { $in: vendorIds } }).lean(),
    planIds.length ? SubscriptionPlanModel.find({ _id: { $in: planIds } }).lean() : Promise.resolve([]),
  ]);
  const vendorById = new Map(vendors.map((v) => [String((v as AnyDoc)._id ?? (v as AnyDoc).id), dom<Vendor>(v as AnyDoc)!]));
  const planById = new Map(domMany<SubscriptionPlan>(plans as AnyDoc[]).map((p) => [p.id, p]));

  let queued = 0;
  for (const sub of subs) {
    // Renewal/expiry date: period end for paid subs, trial end as fallback.
    const endIso = sub.currentPeriodEnd || (sub.isTrial ? sub.trialEndsAt : undefined);
    const endMs = endIso ? Date.parse(endIso) : NaN;
    if (!Number.isFinite(endMs)) continue;
    const daysUntil = Math.ceil((endMs - now.getTime()) / 86400_000);

    const windows: Array<{ key: string; days: number; kind: string; enabled: boolean; offsetDays: number }> = [
      { key: 'd7', days: 7, kind: 'subscription_renewal_reminder', enabled: cfg.remind7d, offsetDays: 7 },
      { key: 'd3', days: 3, kind: 'subscription_renewal_reminder', enabled: cfg.remind3d, offsetDays: 3 },
      { key: 'd1', days: 1, kind: 'subscription_renewal_reminder', enabled: cfg.remind1d, offsetDays: 1 },
      { key: 'expiry', days: 0, kind: 'subscription_expiry_notice', enabled: cfg.onExpiry, offsetDays: 0 },
    ];
    const vendor = vendorById.get(sub.vendorId);
    const plan = sub.planId ? planById.get(sub.planId) : undefined;
    const amountDue = plan?.prices?.[sub.billingInterval || 'monthly'];
    const basePayload = {
      restaurantName: vendor?.settings.restaurantName,
      vendorSlug: vendor?.slug,
      planId: sub.planId,
      planName: plan?.name,
      renewalDate: endIso,
      billingInterval: sub.billingInterval,
      amountDue,
      currency: plan?.currency,
      daysUntilRenewal: daysUntil,
    };
    for (const w of windows) {
      if (!w.enabled || daysUntil > w.days) continue;
      queued += await queueSaasNotification({
        kind: w.kind,
        vendorId: sub.vendorId,
        subscriptionId: sub.id,
        dedupeBase: `renewal:${sub.id}:${endIso}:${w.key}`,
        scheduledFor: new Date(endMs - w.offsetDays * 86400_000).toISOString(),
        channels,
        payload: { ...basePayload, reminderDays: w.days },
      });
    }
  }
  return { scanned: subs.length, queued };
}

/**
 * Admin view of all demo subscriptions with computed remaining days and
 * effective status. Used by the Demo Accounts admin tab.
 */
export async function listDemoSubscriptions(): Promise<DemoSubscriptionInfo[]> {
  const docs = await SubscriptionModel.find({ isDemo: true }).sort({ demoExpiresAt: 1, _id: 1 }).lean();
  if (docs.length === 0) return [];
  const subs = docs.map((c) => dom<VendorSubscription>(c as AnyDoc)!);
  const vendorIds = [...new Set(subs.map((s) => s.vendorId))];
  const [vendors, enquiries] = await Promise.all([
    VendorModel.find({ _id: { $in: vendorIds } }).lean(),
    DemoEnquiryModel.find({ demoVendorId: { $in: vendorIds } }).select({ _id: 1, demoVendorId: 1 }).lean(),
  ]);
  const vendorById = new Map(vendors.map((v) => [String((v as AnyDoc)._id ?? (v as AnyDoc).id), dom<Vendor>(v as AnyDoc)!]));
  const enquiryByVendor = new Map(enquiries.map((e) => [String((e as AnyDoc).demoVendorId), String((e as AnyDoc)._id ?? (e as AnyDoc).id)]));
  return subs.map((sub) => {
    const vendor = vendorById.get(sub.vendorId);
    const expMs = sub.demoExpiresAt ? Date.parse(sub.demoExpiresAt) : NaN;
    const effective = effectiveSubscriptionStatus(sub);
    return {
      subscription: sub,
      vendorName: vendor?.settings.restaurantName,
      vendorSlug: vendor?.slug,
      enquiryId: enquiryByVendor.get(sub.vendorId),
      effectiveStatus: effective,
      daysRemaining: Number.isFinite(expMs) ? Math.ceil((expMs - Date.now()) / 86400_000) : undefined,
      expired: effective === 'expired',
    };
  });
}

// =========================================================================
// SAAS OVERVIEW STATS (admin dashboard)
// =========================================================================
export async function getSaasOverview() {
  const [plans, features, enquiries, subs, vendors] = await Promise.all([
    SubscriptionPlanModel.countDocuments({ archived: { $ne: true } }),
    FeatureDefinitionModel.countDocuments({ active: true }),
    DemoEnquiryModel.countDocuments({ status: 'new' }),
    SubscriptionModel.countDocuments({ status: { $in: ['trial', 'active'] } }),
    VendorModel.countDocuments({}),
  ]);
  return { plans, features, newEnquiries: enquiries, activeSubscriptions: subs, totalVendors: vendors };
}
