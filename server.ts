import 'dotenv/config';
import compression from 'compression';
import crypto from 'crypto';
import { lookup } from 'dns/promises';
import express from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import QRCode from 'qrcode';
import {
  hashPassword,
  requireAuth,
  requireSuperAdmin,
  requireVendor,
  requireVendorPermission,
  requestVendor,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type AuthedRequest,
} from './server/auth.js';
import { dispatchVendorNotification } from './server/notifications.js';
import {
  computeVendorOrderDraft,
  createGatewayIntent,
  resolveOrderLines,
  finalizePublicOrder,
  getPublicPaymentCapabilities,
  recordBillSettlementPayments,
  verifyAndFinalizeGatewayPayment,
  type PublicOrderRequestBody,
  type VerifyGatewayPayload,
} from './server/payments.js';
import { attachWebSocketServer, broadcastEvent, fetchEventsSince } from './server/realtime.js';
import {
  ensureCustomerSession,
  hashCustomerSessionToken,
  resolveCustomerSession,
} from './server/customer-sessions.js';
import {
  allModulesEnabled,
  defaultOrderTypes,
  defaultPaymentMethods,
  defaultPlatformSettings,
  defaultVendorOfferPopup,
  defaultVendorOffers,
  defaultVendorSeo,
} from './server/seed.js';
import {
  addBill,
  addCampaign,
  addMenuItem,
  addOrder,
  addReview,
  addTable,
  addVendor,
  addVendorRole,
  addVendorUser,
  attachOrderToTableSession,
  deleteBill,
  deleteCustomer,
  deleteLoginBrandingDraft,
  deleteMenuItem,
  deleteOrder,
  deleteReview,
  deleteTable,
  deleteVendor,
  deleteVendorRole,
  deleteVendorUser,
  findReviewByOrderId,
  findSuperAdminByCredential,
  findVendorByCredential,
  findVendorOwnerCredential,
  findVendorUserByCredential,
  ambientSession,
  formatBillNumber,
  formatOrderNumber,
  getLoginBrandingDraft,
  getOrderById,
  getOrderByIdGlobal,
  getOrderByTrackTokenHash,
  getPlatformAnalytics,
  getPlatformSettings,
  getPublishedReviewStats,
  getPublicCache,
  getPublicPlatformJsonCache,
  getPublicVendorsListJsonCache,
  getReviewById,
  getTableById,
  getTableByNumber,
  getVendorById,
  getVendorBySlug,
  getVendorRoleById,
  getVendorUserById,
  initStore,
  invalidatePublicCache,
  listBills,
  listCampaigns,
  listCustomers,
  listMenuItems,
  listNotificationLogs,
  listNotificationLogsPage,
  listNotificationTemplates,
  listOrders,
  listOrdersByCustomerSession,
  revokeCustomerSession,
  listPublishedReviews,
  listRecentReviews,
  listReviews,
  listTables,
  listVendorRoles,
  listVendorUsers,
  listVendors,
  nextSequence,
  PaymentModel,
  permissionsWithinScope,
  sanitizeVendor,
  sanitizeVendorUser,
  saveLoginBrandingDraft,
  setPublicCache,
  setPublicPlatformJsonCache,
  setPublicVendorsListJsonCache,
  syncStoreIfStale,
  updateMenuItem,
  updateNotificationTemplate,
  updateOrder,
  updatePlatformSettings,
  updateReview,
  updateTable,
  updateVendor,
  updateVendorRole,
  updateVendorUser,
  upsertCustomerFromOrder,
  withTransaction,
} from './server/store.js';
import {
  assignDefaultPlanToVendor,
  assignSubscription,
  archiveSubscriptionPlan,
  checkPersistentRateLimit,
  checkPlanLimit,
  createDemoEnquiry,
  createFeatureDefinition,
  createSubscriptionPlan,
  deleteDemoEnquiry,
  deleteFeatureDefinition,
  duplicateSubscriptionPlan,
  ensureSaasSeeded,
  expireOverdueSubscriptions,
  extendSubscription,
  getDemoEnquiry,
  getDemoEnquiryStats,
  getLeadStats,
  getPublicPricingPayload,
  getSaasOverview,
  getSaasSettings,
  getSubscriptionPlan,
  getVendorSubscription,
  getVendorUsageSummary,
  invalidateEntitlementsCache,
  isLeadConverted,
  isPlatformAdmin,
  isValidEnquiryStatus,
  isValidLeadSource,
  listDemoEnquiries,
  listDemoSubscriptions,
  listFeatureDefinitions,
  listPlatformAdmins,
  listSaasNotifications,
  listSubscriptionHistory,
  listSubscriptionPlans,
  listVendorSubscriptions,
  markEnquiryConverted,
  markEnquiryDemoProvisioned,
  recordSubscriptionHistory,
  reorderSubscriptionPlans,
  deleteSubscriptionHistoryEntry,
  supersedeDemoSubscriptions,
  resolveEffectiveEntitlements,
  updateDemoEnquiry,
  updateFeatureDefinition,
  updateSaasSettings,
  updateSubscription,
  updateSubscriptionHistoryNotes,
  updateSubscriptionPlan,
} from './server/saas.js';
import { getSaasJobStatus, runSaasScheduledJobs } from './server/saas-jobs.js';
import { getUsageSummary, getVendorUsageDetail, trackFeatureUsage } from './server/usage.js';
import { hasOwnBranding, sanitizeLoginBrandingContent } from './server/login-branding.js';
import { isSafeHexColor, isSafeImageUrl } from './server/validators.js';
import { buildComboParts, toPublicMenuItems } from './server/menu-visibility.js';
import {
  dismissVendorRecommendation,
  evaluateAllUpgradeSuggestions,
  evaluateVendorUpgradeSuggestions,
  listPlanRecommendations,
  listVendorRecommendations,
  updatePlanRecommendationStatus,
} from './server/saas-upgrade.js';
import {
  convertQuotation,
  createQuotation,
  deleteQuotation,
  duplicateQuotation,
  getQuotation,
  listQuotations,
  previewQuotation,
  transitionQuotation,
  updateQuotation,
} from './server/saas-quotations.js';
import type { QuotationInput } from './src/shared/types.js';
import {
  defaultLoginBranding,
  mergeLoginBranding,
  resolveLoginBranding,
} from './src/shared/login-branding.js';
import {
  computeCouponDiscount,
  couponStats,
  createCoupon,
  deleteCoupon,
  getCoupon,
  listCoupons,
  listRedemptions,
  listVendorCouponRedemptions,
  normalizeCouponCode,
  redeemCoupon,
  setCouponActive,
  updateCoupon,
  validateCoupon,
} from './server/saas-coupons.js';
import type { CouponInput } from './server/saas-coupons.js';
import {
  buildOfferStatsForPlatform,
  buildOfferStatsForVendor,
  claimOffer,
  getCustomerOfferHistory,
  getPublicOfferCenter,
  getPublicOfferStatuses,
  listOfferRedemptions,
  validateOfferForCustomer,
  voidRedemptionsForOrder,
} from './server/offer-redemptions.js';
import {
  createSubscriptionPayment,
  getCollectedRevenue,
  getContractedMrr,
  getProjectedRevenue,
  getRevenueTrends,
  listSubscriptionPayments,
  transitionSubscriptionPayment,
} from './server/saas-revenue.js';
import type { PaymentInput } from './server/saas-revenue.js';
import { getActivityFeed, getCommandCenter, getOperationsSummary, getVendorSummary, listScheduledJobs } from './server/saas-command.js';
import {
  EXPORT_LIMIT,
  getVendorAnalytics,
  parseRange,
  parseReportQuery,
  queryBillsReport,
  queryCategoriesReport,
  queryHourlyReport,
  queryOrdersReport,
  queryProductsReport,
} from './server/analytics.js';
import type {
  AuthSessionUser,
  BillingInterval,
  Bill,
  Campaign,
  ComboComponent,
  DemoEnquiry,
  DemoEnquiryStatus,
  DietaryType,
  DiningTable,
  FeatureDefinition,
  LeadSource,
  LoginBranding,
  LoginBrandingContent,
  LoginBrandingSettingsResponse,
  MenuItem,
  NotificationTemplate,
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  OfferPopupConfig,
  PaymentGatewayProvider,
  PaymentMode,
  PermissionModuleKey,
  PlatformSettings,
  PublicLoginBrandingResponse,
  PublicVendorProfile,
  Review,
  ReviewStatus,
  SaasSettings,
  SeoConfig,
  SidebarModuleKey,
  SpecialOffer,
  SubscriptionPlan,
  SubscriptionStatus,
  Vendor,
  VendorPermissions,
  VendorRole,
  VendorSubscription,
  VendorUser,
} from './src/shared/types.js';

const PORT = Number(process.env.PORT) || 3000;

/**
 * Public-safe order shape for anonymous/semi-public surfaces: the legacy
 * ?order= tracker links, ?track= recovery, the customer session order list,
 * and the publicly subscribable `order:<id>` realtime room. Strips customer
 * contact details, delivery address, payment split internals, session ids and
 * the tracking-token hash — none of which the storefront needs.
 */
function publicOrderPayload(order: Order): Order {
  const {
    customerPhone: _customerPhone,
    customerEmail: _customerEmail,
    deliveryAddress: _deliveryAddress,
    splitDetails: _splitDetails,
    customerSessionId: _customerSessionId,
    diningSessionId: _diningSessionId,
    trackTokenHash: _trackTokenHash,
    ...rest
  } = order;
  return rest;
}

/**
 * Order status broadcasts go to two audiences with different trust levels:
 * the vendor room gets the full document (POS/KDS need everything); the
 * public `order:<id>` room only ever receives the sanitized payload.
 */
function broadcastOrderUpdated(vendorId: string, order: Order): void {
  broadcastEvent(
    { type: 'order:updated', vendorId, orderId: order.id, payload: order },
    [`vendor:${vendorId}`]
  );
  broadcastEvent(
    { type: 'order:updated', vendorId, orderId: order.id, payload: publicOrderPayload(order) },
    [`order:${order.id}`]
  );
}

function sanitizeDietaryTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== 'string') continue;
    const v = t.trim().slice(0, 40);
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= 10) break;
  }
  return out;
}

function sanitizeDishRating(raw: unknown): number | undefined {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(5, Math.round(n * 2) / 2);
}

function sanitizeReviewText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().slice(0, 500);
  return v || undefined;
}

function isSafeExternalUrl(url: string | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (trimmed === '') return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeOfferLimits(raw: {
  perCustomerLimit?: unknown;
  totalLimit?: unknown;
  maxDiscount?: unknown;
  maxClaims?: unknown;
  startsAt?: unknown;
  expiresAt?: unknown;
}): Pick<
  SpecialOffer,
  'perCustomerLimit' | 'totalLimit' | 'maxDiscount' | 'maxClaims' | 'startsAt' | 'expiresAt'
> {
  const out: Pick<
    SpecialOffer,
    'perCustomerLimit' | 'totalLimit' | 'maxDiscount' | 'maxClaims' | 'startsAt' | 'expiresAt'
  > = {};
  const perCustomer = Number(raw.perCustomerLimit);
  if (Number.isFinite(perCustomer) && perCustomer > 0) {
    out.perCustomerLimit = Math.min(1000, Math.floor(perCustomer));
  }
  const total = Number(raw.totalLimit);
  if (Number.isFinite(total) && total > 0) {
    out.totalLimit = Math.min(1000000, Math.floor(total));
  }
  const maxDiscount = Number(raw.maxDiscount);
  if (Number.isFinite(maxDiscount) && maxDiscount > 0) {
    out.maxDiscount = Math.min(10000000, Math.floor(maxDiscount));
  }
  const maxClaims = Number(raw.maxClaims);
  if (Number.isFinite(maxClaims) && maxClaims > 0) {
    out.maxClaims = Math.min(1000000, Math.floor(maxClaims));
  }
  if (typeof raw.startsAt === 'string' && raw.startsAt.trim() && !Number.isNaN(Date.parse(raw.startsAt))) {
    out.startsAt = new Date(raw.startsAt).toISOString();
  }
  if (typeof raw.expiresAt === 'string' && raw.expiresAt.trim() && !Number.isNaN(Date.parse(raw.expiresAt))) {
    out.expiresAt = new Date(raw.expiresAt).toISOString();
  }
  return out;
}

function sanitizeSpecialOffers(raw: unknown): SpecialOffer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 12)
    .map((item, idx) => {
      const o = item as Partial<SpecialOffer>;
      const title = typeof o.title === 'string' ? o.title.trim() : '';
      if (!title) return null;
      return {
        id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `off-${Date.now()}-${idx}`,
        title,
        subtitle: typeof o.subtitle === 'string' ? o.subtitle.trim() : '',
        code: typeof o.code === 'string' ? o.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : '',
        discountType: o.discountType === 'flat' ? ('flat' as const) : ('percent' as const),
        discountValue: Math.max(0, Number(o.discountValue) || 0),
        minOrder: Math.max(0, Number(o.minOrder) || 0),
        accentColor: typeof o.accentColor === 'string' && o.accentColor.trim() ? o.accentColor.trim() : '#14532D',
        imageUrl:
          typeof o.imageUrl === 'string' && isSafeImageUrl(o.imageUrl) ? o.imageUrl.trim() : '',
        active: o.active !== undefined ? Boolean(o.active) : true,
        ...sanitizeOfferLimits(o),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

function sanitizeOfferPopup(raw: unknown, fallback: OfferPopupConfig): OfferPopupConfig {
  if (!raw || typeof raw !== 'object') return fallback;
  const p = raw as Partial<OfferPopupConfig>;
  return {
    enabled: p.enabled !== undefined ? Boolean(p.enabled) : fallback.enabled,
    kicker: typeof p.kicker === 'string' ? p.kicker.trim() || fallback.kicker : fallback.kicker,
    title: typeof p.title === 'string' ? p.title.trim() || fallback.title : fallback.title,
    description: typeof p.description === 'string' ? p.description.trim() : fallback.description,
    code:
      typeof p.code === 'string'
        ? p.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
        : fallback.code,
    discountType: p.discountType === 'flat' ? ('flat' as const) : ('percent' as const),
    discountValue: Math.max(0, Number(p.discountValue ?? fallback.discountValue) || 0),
    minOrder: Math.max(0, Number(p.minOrder ?? fallback.minOrder) || 0),
    ctaLabel: typeof p.ctaLabel === 'string' ? p.ctaLabel.trim() || 'Claim Offer' : fallback.ctaLabel,
    imageUrl:
      typeof p.imageUrl === 'string' && isSafeImageUrl(p.imageUrl) ? p.imageUrl.trim() : fallback.imageUrl,
    delaySeconds: Math.max(3, Math.min(60, Number(p.delaySeconds ?? fallback.delaySeconds) || 10)),
    ...sanitizeOfferLimits(p),
  };
}

/**
 * Plan-limit guard for mutating vendor routes. Runs after auth middleware so
 * req.authUser.vendorId is populated. Enforces subscription numeric limits
 * (tables, staff users, menu items, …) resolved from the vendor's plan.
 */
function planLimitGuard(limitKey: string, additional = 1) {
  return async (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    try {
      const vendorId = req.authUser?.vendorId;
      if (!vendorId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const vendor = await requestVendor(req, vendorId);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      const check = await checkPlanLimit(vendor, limitKey, additional);
      if (!check.allowed) {
        res.status(403).json({
          error: `Your current plan allows up to ${check.limit} ${limitKey.replace(/_/g, ' ')} (currently ${check.used}). Upgrade your subscription to add more.`,
          code: 'PLAN_LIMIT',
          limitKey,
          limit: check.limit,
          used: check.used,
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Validate + normalize combo component selections against the vendor's own
 * single-product menu. Combos may only contain 'single' items (no nested
 * combos) and must belong to the same vendor (tenant isolation).
 */
async function sanitizeComboComponents(
  vendorId: string,
  raw: unknown,
  excludeItemId?: string
): Promise<{ items: ComboComponent[] } | { error: string }> {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: 'A combo product needs at least one component item.' };
  }
  if (raw.length > 20) {
    return { error: 'A combo can contain at most 20 items.' };
  }
  const menu = await listMenuItems(vendorId);
  const byId = new Map(menu.filter((m) => m.id !== excludeItemId).map((m) => [m.id, m]));
  const seen = new Set<string>();
  const items: ComboComponent[] = [];
  for (const entry of raw) {
    const e = entry as Partial<ComboComponent>;
    const menuItemId = typeof e.menuItemId === 'string' ? e.menuItemId.trim() : '';
    const qty = Math.floor(Number(e.qty));
    if (!menuItemId || !Number.isFinite(qty) || qty < 1 || qty > 20) {
      return { error: 'Each combo item needs a valid product and quantity (1–20).' };
    }
    const component = byId.get(menuItemId);
    if (!component) {
      return { error: 'Combo items must be existing products from your own menu.' };
    }
    if ((component.productType || 'single') === 'combo') {
      return { error: 'Combo products cannot contain other combo products.' };
    }
    if (seen.has(menuItemId)) {
      return { error: 'Each product can only appear once in a combo — increase its quantity instead.' };
    }
    seen.add(menuItemId);
    items.push({ menuItemId, qty });
  }
  return { items };
}

function buildPublicVendorProfile(v: Vendor): PublicVendorProfile {
  return {
    id: v.id,
    slug: v.slug,
    status: v.status,
    settings: v.settings,
    activeChannels: {
      whatsapp: Boolean(v.entitlements.whatsappAlerts && v.settings.vendorWhatsappEnabled),
      email: Boolean(v.entitlements.emailAlerts && v.settings.vendorEmailEnabled),
      adminWhatsappEnabled: v.entitlements.whatsappAlerts,
      adminEmailEnabled: v.entitlements.emailAlerts,
      collectPhone: v.entitlements.collectPhone === true || v.entitlements.whatsappAlerts,
      collectEmail: v.entitlements.collectEmail === true || v.entitlements.emailAlerts,
    },
  };
}

// =========================================================================
// RBAC HELPERS
// =========================================================================
// Returns 'owner' for the primary vendor account (unrestricted) or the staff
// user's role permissions. Empty object = no permissions.
async function actorPermissions(user: AuthSessionUser): Promise<'owner' | VendorPermissions> {
  if (!user.vendorUserId) return 'owner';
  const staff = await getVendorUserById(user.vendorUserId);
  if (!staff || !staff.active) return {};
  const role = await getVendorRoleById(staff.roleId);
  return role?.permissions || {};
}

async function staffHasPermission(
  user: AuthSessionUser,
  perm: PermissionModuleKey,
  action: string
): Promise<boolean> {
  const perms = await actorPermissions(user);
  if (perms === 'owner') return true;
  return (perms[perm] || []).includes(action);
}

function sanitizePermissions(raw: unknown): VendorPermissions {
  const out: VendorPermissions = {};
  if (!raw || typeof raw !== 'object') return out;
  const validActions = new Set([
    'view',
    'create',
    'edit',
    'delete',
    'update_status',
    'approve',
    'hide',
    'reply',
    'export',
  ]);
  for (const [mod, actions] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(actions)) continue;
    const clean = Array.from(
      new Set(actions.filter((a): a is string => typeof a === 'string' && validActions.has(a)))
    );
    if (clean.length > 0) {
      out[mod as keyof VendorPermissions] = clean;
    }
  }
  return out;
}

function sanitizeReviewMessage(raw: unknown, max = 1000): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, max);
}

function publicReviewPayload(r: Review) {
  return {
    id: r.id,
    customerName: r.customerName,
    rating: r.rating,
    message: r.message,
    vendorReply: r.vendorReply || undefined,
    createdAt: r.createdAt,
  };
}

async function broadcastReviewChange(review: Review): Promise<void> {
  const vendor = await getVendorById(review.vendorId);
  invalidatePublicCache(vendor?.slug);
  broadcastEvent(
    { type: 'review:updated', vendorId: review.vendorId, vendorSlug: vendor?.slug, payload: review },
    [`vendor:${review.vendorId}`, `public:${vendor?.slug || ''}`].filter(Boolean)
  );
}

function formatStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'placed':
      return 'Order Placed';
    case 'preparing':
      return 'Accepted & Preparing';
    case 'ready':
      return 'Ready / Served';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
  }
}

function normalizeOrigin(value: string | undefined): string {
  return value?.trim().replace(/\/+$/, '') || '';
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const addOrigin = (value: string | undefined) => {
    const normalized = normalizeOrigin(value);
    if (normalized) origins.add(normalized);
  };

  for (const envValue of [process.env.CORS_ORIGINS, process.env.CORS_ORIGIN, process.env.APP_URL, process.env.FRONTEND_URL]) {
    for (const origin of (envValue || '').split(',')) {
      addOrigin(origin);
    }
  }

  // Production domains for the split frontend/backend deployment
  addOrigin('https://tablecraft.datawyntechnologies.com');
  addOrigin('https://table-cart-backend-omega.vercel.app');

  if (process.env.NODE_ENV !== 'production') {
    addOrigin('http://localhost:3000');
    addOrigin('http://localhost:4173');
    addOrigin('http://localhost:5173');
  }

  return origins;
}

let storeInitPromise: Promise<void> | null = null;
function ensureStoreInitialized(): Promise<void> {
  storeInitPromise ??= initStore().then(async () => {
    await ensureSaasSeeded();
    await expireOverdueSubscriptions();
  });
  return storeInitPromise;
}

function configureApp(app: express.Express): void {
  app.disable('x-powered-by');

  const allowedOrigins = getAllowedOrigins();
  app.use((req, res, next) => {
    const origin = normalizeOrigin(req.headers.origin);
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With,X-Customer-Session');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use((_req, _res, next) => {
    void ensureStoreInitialized()
      .then(() => syncStoreIfStale())
      .then(
        () => next(),
        (err) => next(err)
      );
  });

  if (process.env.NODE_ENV === 'production') {
    app.use(compression({ threshold: 512 }));
  } else {
    app.use('/api', compression({ threshold: 512 }));
  }
  app.use(express.json({ limit: '4mb' }));

  // CSP violation reports (Report-Only mode). Accepts both legacy
  // application/csp-report and the newer application/reports+json formats.
  app.post(
    '/api/csp-report',
    express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: '256kb' }),
    (req, res) => {
      const body = req.body as { 'csp-report'?: Record<string, unknown>; type?: string } | Record<string, unknown>[];
      const reports = Array.isArray(body) ? body : [body?.['csp-report'] ?? body];
      for (const report of reports) {
        if (report && typeof report === 'object') {
          const r = report as Record<string, unknown>;
          console.warn(
            '[csp-report]',
            JSON.stringify({
              directive: r['effective-directive'] ?? r.effectiveDirective,
              blocked: String(r['blocked-uri'] ?? r.blockedURL ?? '').slice(0, 200),
              document: String(r['document-uri'] ?? r.documentURL ?? '').slice(0, 200),
            })
          );
        }
      }
      res.status(204).end();
    }
  );

  const qrDataUrlCache = new Map<string, string>();

  // =========================================================================
  // AUTHENTICATION PORTALS
  // =========================================================================
  app.post('/api/auth/admin/login', async (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }
    const admin = await findSuperAdminByCredential(identifier);
    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      res.status(401).json({ error: 'Invalid Super Admin credentials.' });
      return;
    }
    const user: AuthSessionUser = {
      role: 'super_admin',
      userId: admin.id,
      email: admin.email,
      username: admin.username,
      name: admin.name,
    };
    const token = signSessionToken(user);
    res.json({ token, user });
  });

  const vendorLoginHandler = async (req: express.Request, res: express.Response) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }

    // 1) Primary vendor (owner) account — credentials live in `users`.
    const ownerCred = await findVendorOwnerCredential(identifier);
    if (ownerCred && verifyPassword(password, ownerCred.passwordHash)) {
      const vendor = await getVendorById(ownerCred.vendorId);
      if (vendor && vendor.status !== 'suspended' && ownerCred.active) {
        const user: AuthSessionUser = {
          role: 'vendor',
          userId: vendor.id,
          email: vendor.loginEmail,
          username: vendor.loginUsername,
          name: vendor.settings.restaurantName,
          vendorId: vendor.id,
          vendorSlug: vendor.slug,
        };
        const token = signSessionToken(user);
        res.json({ token, user, vendor: sanitizeVendor(vendor) });
        return;
      }
      if (vendor?.status === 'suspended' || !ownerCred.active) {
        res.status(403).json({
          error: 'This restaurant account is currently suspended. Please contact platform support.',
        });
        return;
      }
    }

    // 2) Staff user account created inside the vendor dashboard
    const staff = await findVendorUserByCredential(identifier);
    if (staff && verifyPassword(password, staff.passwordHash)) {
      const owner = await getVendorById(staff.vendorId);
      if (!owner) {
        res.status(401).json({ error: 'Invalid restaurant vendor credentials.' });
        return;
      }
      if (owner.status === 'suspended') {
        res.status(403).json({
          error: 'This restaurant account is currently suspended. Please contact platform support.',
        });
        return;
      }
      if (!staff.active) {
        res.status(403).json({ error: 'This staff account has been deactivated. Contact your manager.' });
        return;
      }
      const user: AuthSessionUser = {
        role: 'vendor',
        userId: staff.id,
        email: staff.email || staff.username,
        username: staff.username,
        name: staff.name,
        vendorId: owner.id,
        vendorSlug: owner.slug,
        vendorUserId: staff.id,
      };
      const role = await getVendorRoleById(staff.roleId);
      const token = signSessionToken(user);
      res.json({
        token,
        user,
        vendor: sanitizeVendor(owner),
        permissions: role?.permissions || {},
        roleName: role?.name || 'Staff',
        vendorUser: sanitizeVendorUser(staff),
      });
      return;
    }

    res.status(401).json({ error: 'Invalid restaurant vendor credentials.' });
  };

  app.post('/api/auth/vendor/login', vendorLoginHandler);

  // Unified login: the server determines the role — the client never sends one.
  // Super Admin credentials are checked first; anything else falls through to
  // the vendor owner/staff credential flow.
  app.post('/api/auth/login', async (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }
    const admin = await findSuperAdminByCredential(identifier);
    if (admin && verifyPassword(password, admin.passwordHash)) {
      const user: AuthSessionUser = {
        role: 'super_admin',
        userId: admin.id,
        email: admin.email,
        username: admin.username,
        name: admin.name,
      };
      const token = signSessionToken(user);
      res.json({ token, user });
      return;
    }
    await vendorLoginHandler(req, res);
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'vendor' && user.vendorId) {
      const vendor = await getVendorById(user.vendorId);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      if (vendor.status === 'suspended') {
        res.status(403).json({ error: 'Account suspended' });
        return;
      }
      const payload: Record<string, unknown> = { user, vendor: sanitizeVendor(vendor) };
      if (user.vendorUserId) {
        const staff = await getVendorUserById(user.vendorUserId);
        if (!staff || staff.vendorId !== vendor.id || !staff.active) {
          res.status(403).json({ error: 'Staff account is inactive or not found.' });
          return;
        }
        const role = await getVendorRoleById(staff.roleId);
        payload.permissions = role?.permissions || {};
        payload.roleName = role?.name || 'Staff';
        payload.vendorUser = sanitizeVendorUser(staff);
      }
      res.json(payload);
      return;
    }
    res.json({ user });
  });

  // =========================================================================
  // SUPER ADMIN ROUTES
  // =========================================================================
  app.get('/api/admin/overview', requireSuperAdmin, async (_req, res) => {
    const [vendors, analytics, platformSettings] = await Promise.all([
      listVendors(),
      getPlatformAnalytics(),
      getPlatformSettings(),
    ]);
    res.json({ vendors, analytics, platformSettings });
  });

  app.get('/api/admin/settings', requireSuperAdmin, async (_req, res) => {
    const platformSettings = await getPlatformSettings();
    res.json({ platformSettings });
  });

  app.put('/api/admin/settings', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<PlatformSettings>;
    if (
      !isSafeImageUrl(body.logoUrl) ||
      !isSafeImageUrl(body.seo?.ogImageUrl) ||
      !isSafeImageUrl(body.offerPopup?.imageUrl)
    ) {
      res.status(400).json({ error: 'Invalid logo, OpenGraph, or offer popup image URL.' });
      return;
    }
    if (body.seo?.canonicalUrl && !isSafeExternalUrl(body.seo.canonicalUrl)) {
      res.status(400).json({ error: 'Canonical URL must start with http:// or https://.' });
      return;
    }
    if (!isSafeHexColor(body.primaryColor) || !isSafeHexColor(body.secondaryColor)) {
      res.status(400).json({ error: 'Theme colors must be valid hex values (e.g. #F97316).' });
      return;
    }
    const sl = body.socialLinks;
    if (
      sl &&
      (!isSafeExternalUrl(sl.website) ||
        !isSafeExternalUrl(sl.instagram) ||
        !isSafeExternalUrl(sl.twitter) ||
        !isSafeExternalUrl(sl.linkedin) ||
        !isSafeExternalUrl(sl.facebook))
    ) {
      res.status(400).json({ error: 'Social media links must use valid http:// or https:// URLs.' });
      return;
    }

    const currentSettings = await getPlatformSettings();
    const defSeo = defaultPlatformSettings().seo!;
    const nextSeo: SeoConfig | undefined = body.seo
      ? {
          metaTitle: body.seo.metaTitle?.trim() || currentSettings.seo?.metaTitle || defSeo.metaTitle,
          metaDescription:
            body.seo.metaDescription?.trim() || currentSettings.seo?.metaDescription || defSeo.metaDescription,
          keywords: body.seo.keywords !== undefined ? body.seo.keywords.trim() : currentSettings.seo?.keywords || defSeo.keywords,
          ogTitle: body.seo.ogTitle?.trim() || body.seo.metaTitle?.trim() || currentSettings.seo?.ogTitle || defSeo.ogTitle,
          ogDescription:
            body.seo.ogDescription?.trim() ||
            body.seo.metaDescription?.trim() ||
            currentSettings.seo?.ogDescription ||
            defSeo.ogDescription,
          ogImageUrl:
            body.seo.ogImageUrl !== undefined
              ? body.seo.ogImageUrl.trim()
              : currentSettings.seo?.ogImageUrl || defSeo.ogImageUrl,
          canonicalUrl:
            body.seo.canonicalUrl !== undefined
              ? body.seo.canonicalUrl.trim()
              : currentSettings.seo?.canonicalUrl || '',
          robotsIndex:
            body.seo.robotsIndex !== undefined
              ? Boolean(body.seo.robotsIndex)
              : currentSettings.seo?.robotsIndex ?? true,
          structuredDataEnabled:
            body.seo.structuredDataEnabled !== undefined
              ? Boolean(body.seo.structuredDataEnabled)
              : currentSettings.seo?.structuredDataEnabled ?? true,
        }
      : undefined;

    const nextOffers =
      body.specialOffers !== undefined ? sanitizeSpecialOffers(body.specialOffers) : undefined;
    const nextPopup =
      body.offerPopup !== undefined
        ? sanitizeOfferPopup(
            body.offerPopup,
            currentSettings.offerPopup || defaultPlatformSettings().offerPopup!
          )
        : undefined;

    const updated = await updatePlatformSettings({
      ...(body.companyName !== undefined ? { companyName: body.companyName.trim() || 'TableCraft' } : {}),
      ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl.trim() } : {}),
      ...(body.tagline !== undefined ? { tagline: body.tagline.trim() } : {}),
      ...(body.location !== undefined ? { location: body.location.trim() } : {}),
      ...(body.address !== undefined ? { address: body.address.trim() } : {}),
      ...(body.primaryColor !== undefined ? { primaryColor: body.primaryColor.trim() } : {}),
      ...(body.secondaryColor !== undefined ? { secondaryColor: body.secondaryColor.trim() } : {}),
      ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail.trim() } : {}),
      ...(body.contactPhone !== undefined ? { contactPhone: body.contactPhone.trim() } : {}),
      ...(sl
        ? {
            socialLinks: {
              website: (sl.website || '').trim(),
              instagram: (sl.instagram || '').trim(),
              twitter: (sl.twitter || '').trim(),
              linkedin: (sl.linkedin || '').trim(),
              facebook: (sl.facebook || '').trim(),
            },
          }
        : {}),
      ...(nextSeo ? { seo: nextSeo } : {}),
      ...(nextOffers !== undefined ? { specialOffers: nextOffers } : {}),
      ...(nextPopup !== undefined ? { offerPopup: nextPopup } : {}),
    });

    broadcastEvent({ type: 'platform:updated', payload: updated }, ['admin', 'public:platform']);
    res.json({ platformSettings: updated });
  });

  // =========================================================================
  // LOGIN PAGE BRANDING — SUPER ADMIN (platform scope)
  // Published config lives on platformSettings.loginBranding; unpublished work
  // lives in the dedicated loginbrandingdrafts collection (never public).
  // =========================================================================
  async function buildLoginBrandingResponse(
    published: LoginBranding | null | undefined,
    scope: 'platform' | `vendor:${string}`,
    platformBranding?: LoginBrandingContent | null
  ): Promise<LoginBrandingSettingsResponse> {
    const draftDoc = await getLoginBrandingDraft(scope);
    const draft = (draftDoc?.draft as LoginBrandingContent | undefined) || null;
    const effective = mergeLoginBranding(
      defaultLoginBranding(),
      platformBranding || null,
      published || null,
      draft
    );
    return { published: published || null, draft, effective };
  }

  app.get('/api/admin/login-branding', requireSuperAdmin, async (_req, res) => {
    const s = await getPlatformSettings();
    res.json(await buildLoginBrandingResponse(s.loginBranding, 'platform'));
  });

  app.put('/api/admin/login-branding', requireSuperAdmin, async (req, res) => {
    const body = req.body as { branding?: unknown; publish?: boolean };
    const content = sanitizeLoginBrandingContent(body?.branding);
    if (body?.publish) {
      const updated = await updatePlatformSettings({
        loginBranding: hasOwnBranding(content)
          ? { ...content, publishedAt: new Date().toISOString() }
          : undefined,
      });
      await deleteLoginBrandingDraft('platform');
      broadcastEvent({ type: 'platform:updated', payload: updated }, ['admin', 'public:platform']);
      res.json(await buildLoginBrandingResponse(updated.loginBranding, 'platform'));
      return;
    }
    await saveLoginBrandingDraft('platform', 'platform', undefined, content);
    res.json(await buildLoginBrandingResponse((await getPlatformSettings()).loginBranding, 'platform'));
  });

  app.post('/api/admin/login-branding/publish', requireSuperAdmin, async (req, res) => {
    const body = req.body as { branding?: unknown } | undefined;
    let content: LoginBrandingContent | null = null;
    if (body && body.branding !== undefined) {
      content = sanitizeLoginBrandingContent(body.branding);
    } else {
      const draftDoc = await getLoginBrandingDraft('platform');
      if (draftDoc?.draft) content = draftDoc.draft as LoginBrandingContent;
    }
    if (!content) {
      res.status(400).json({ error: 'No login branding draft to publish.' });
      return;
    }
    const updated = await updatePlatformSettings({
      loginBranding: hasOwnBranding(content)
        ? { ...content, publishedAt: new Date().toISOString() }
        : undefined,
    });
    await deleteLoginBrandingDraft('platform');
    broadcastEvent({ type: 'platform:updated', payload: updated }, ['admin', 'public:platform']);
    res.json(await buildLoginBrandingResponse(updated.loginBranding, 'platform'));
  });

  app.post('/api/admin/login-branding/restore', requireSuperAdmin, async (_req, res) => {
    const updated = await updatePlatformSettings({ loginBranding: undefined });
    await deleteLoginBrandingDraft('platform');
    broadcastEvent({ type: 'platform:updated', payload: updated }, ['admin', 'public:platform']);
    res.json(await buildLoginBrandingResponse(null, 'platform'));
  });

  // Platform-level offer redemption stats + history (Super Admin only).
  app.get('/api/admin/offers/stats', requireSuperAdmin, async (_req, res) => {
    const stats = await buildOfferStatsForPlatform();
    res.json({ stats });
  });

  app.get('/api/admin/offers/redemptions', requireSuperAdmin, async (req, res) => {
    const offerKey = typeof req.query.offerKey === 'string' ? req.query.offerKey : undefined;
    const scope =
      req.query.scope === 'vendor' || req.query.scope === 'platform' || req.query.scope === 'popup'
        ? (req.query.scope as 'vendor' | 'platform' | 'popup')
        : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : undefined;
    const status =
      req.query.status === 'redeemed' ||
      req.query.status === 'reserved' ||
      req.query.status === 'voided' ||
      req.query.status === 'released'
        ? req.query.status
        : undefined;
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query.pageSize) || 20)));
    const { redemptions, total } = await listOfferRedemptions({
      offerKey,
      scope,
      search,
      status,
      skip: (page - 1) * pageSize,
      limit: pageSize,
    });
    res.json({ redemptions, total, page, pageSize });
  });

  app.get('/api/admin/vendors', requireSuperAdmin, async (_req, res) => {
    const vendors = await listVendors();
    res.json({ vendors });
  });

  app.post('/api/admin/vendors', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = req.body as {
      restaurantName?: string;
      slug?: string;
      cuisineType?: string;
      tagline?: string;
      phone?: string;
      supportEmail?: string;
      address?: string;
      gstin?: string;
      currencySymbol?: string;
      taxPercentage?: number;
      loginEmail?: string;
      loginUsername?: string;
      password?: string;
      whatsappAlerts?: boolean;
      emailAlerts?: boolean;
      collectPhone?: boolean;
      collectEmail?: boolean;
      sidebarModules?: Partial<Record<SidebarModuleKey, boolean>>;
      tableCount?: number;
      logoUrl?: string;
    };

    if (!body.restaurantName?.trim() || !body.slug?.trim() || !body.loginEmail?.trim() || !body.password) {
      res.status(400).json({ error: 'Restaurant name, slug, login email, and password are required.' });
      return;
    }

    const cleanSlug = body.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!cleanSlug) {
      res.status(400).json({ error: 'Invalid URL slug.' });
      return;
    }

    const existingSlug = await getVendorBySlug(cleanSlug);
    if (existingSlug) {
      res.status(409).json({ error: 'A vendor with this URL slug already exists.' });
      return;
    }
    const existingCred =
      (await findVendorByCredential(body.loginEmail)) ||
      (body.loginUsername ? await findVendorByCredential(body.loginUsername) : undefined);
    if (existingCred) {
      res.status(409).json({ error: 'Login email or username is already assigned to another vendor.' });
      return;
    }

    const vendorId = `v-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const restaurantName = body.restaurantName.trim();
    const whatsappAlerts = body.whatsappAlerts ?? true;
    const emailAlerts = body.emailAlerts ?? true;

    const newVendor: Vendor = {
      id: vendorId,
      slug: cleanSlug,
      status: 'active',
      loginEmail: body.loginEmail.trim().toLowerCase(),
      loginUsername: (body.loginUsername || cleanSlug).trim().toLowerCase(),
      passwordHash: hashPassword(body.password),
      // SaaS-managed vendor: must hold a subscription; never grandfathered.
      requiresSubscription: true,
      entitlements: {
        whatsappAlerts,
        emailAlerts,
        collectPhone: body.collectPhone ?? true,
        collectEmail: body.collectEmail ?? true,
        sidebarModules: allModulesEnabled(body.sidebarModules || {}),
      },
      settings: {
        restaurantName,
        logoUrl:
          typeof body.logoUrl === 'string' && isSafeImageUrl(body.logoUrl)
            ? body.logoUrl.trim()
            : '',
        tagline: body.tagline?.trim() || 'Freshly prepared dishes & effortless table ordering',
        cuisineType: body.cuisineType?.trim() || 'Modern Dining',
        phone: body.phone?.trim() || '+91 98000 00000',
        supportEmail: body.supportEmail?.trim() || body.loginEmail.trim().toLowerCase(),
        address: body.address?.trim() || 'Main Boulevard, City Center',
        gstin: body.gstin?.trim() || '29AAACT0000A1Z5',
        currencySymbol: body.currencySymbol?.trim() || '₹',
        taxPercentage: typeof body.taxPercentage === 'number' ? body.taxPercentage : 5,
        primaryColor: '#0F172A',
        secondaryColor: '#0D9488',
        themeMode: 'light',
        heroBannerUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
        openingHours: '10:00 AM – 11:00 PM Daily',
        vendorWhatsappEnabled: whatsappAlerts,
        vendorEmailEnabled: emailAlerts,
        orderTypes: defaultOrderTypes(),
        paymentMethods: defaultPaymentMethods(`${cleanSlug.replace(/[^a-z0-9]/g, '')}@upi`),
        seo: defaultVendorSeo(
          restaurantName,
          body.cuisineType?.trim() || 'Modern Dining',
          body.tagline?.trim() || 'Freshly prepared dishes & effortless table ordering',
          '/src/assets/images/hero_bistro_banner_1796549760024.jpg'
        ),
        menuCategories: ['Signature Dishes', 'Starters', 'Beverages'],
        specialOffers: defaultVendorOffers(restaurantName, cleanSlug),
        offerPopup: defaultVendorOfferPopup(
          restaurantName,
          cleanSlug,
          '/src/assets/images/hero_bistro_banner_1796549760024.jpg'
        ),
      },
      createdAt: now,
      updatedAt: now,
    };

    const count = Math.min(Math.max(Number(body.tableCount) || 4, 1), 30);
    const initialTables: DiningTable[] = Array.from({ length: count }, (_, i) => ({
      id: `t-${vendorId}-${i + 1}`,
      vendorId,
      number: `T${i + 1}`,
      label: `Table ${i + 1}`,
      capacity: i % 2 === 0 ? 4 : 2,
      zone: 'Main Hall',
      status: 'vacant',
      activeOrderIds: [],
    }));

    const initialTemplates: NotificationTemplate[] = [
      {
        id: `tpl-${vendorId}-wa-confirm`,
        vendorId,
        key: 'order_confirmation',
        name: 'Order Confirmation',
        channel: 'whatsapp',
        body: `Hi {{customerName}}, your order {{orderNumber}} at ${restaurantName} (Table {{tableNumber}}) is confirmed! Total: {{total}}.`,
      },
      {
        id: `tpl-${vendorId}-wa-status`,
        vendorId,
        key: 'status_update',
        name: 'Live Status Update',
        channel: 'whatsapp',
        body: `Update from ${restaurantName}: Order {{orderNumber}} is now *{{statusLabel}}*.`,
      },
      {
        id: `tpl-${vendorId}-em-confirm`,
        vendorId,
        key: 'order_confirmation',
        name: 'Email Order Confirmation',
        channel: 'email',
        subject: `${restaurantName} — Order {{orderNumber}} Confirmed`,
        body: `Hello {{customerName}}, we received your order {{orderNumber}} for {{total}}.`,
      },
      {
        id: `tpl-${vendorId}-em-invoice`,
        vendorId,
        key: 'digital_invoice',
        name: 'Digital GST Invoice',
        channel: 'email',
        subject: `Receipt from ${restaurantName} ({{billNumber}})`,
        body: `Thank you for dining with ${restaurantName}, {{customerName}}! Invoice {{billNumber}} for {{total}}.`,
      },
    ];

    const created = await addVendor(newVendor, initialTables, initialTemplates);
    // New vendors are SaaS-managed: auto-assign the configured default plan
    // as a trial when one is set in Pricing & Sales settings.
    await assignDefaultPlanToVendor(created.id, req.authUser?.userId).catch((err) =>
      console.error('Default plan assignment failed:', (err as Error).message)
    );
    invalidateEntitlementsCache(created.id);
    broadcastEvent({ type: 'vendor:created', vendorId: created.id, payload: created }, ['admin']);
    res.status(201).json({ vendor: created });
  });

  app.patch('/api/admin/vendors/:vendorId', requireSuperAdmin, async (req, res) => {
    const { vendorId } = req.params;
    const body = req.body as {
      restaurantName?: string;
      slug?: string;
      status?: 'active' | 'suspended';
      loginEmail?: string;
      loginUsername?: string;
      password?: string;
      cuisineType?: string;
      phone?: string;
      logoUrl?: string;
      entitlements?: {
        whatsappAlerts?: boolean;
        emailAlerts?: boolean;
        collectPhone?: boolean;
        collectEmail?: boolean;
        sidebarModules?: Partial<Record<SidebarModuleKey, boolean>>;
      };
    };

    const current = await getVendorById(vendorId);
    if (!current) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }

    if (body.slug && body.slug.trim().toLowerCase() !== current.slug) {
      const cleanSlug = body.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      const dup = await getVendorBySlug(cleanSlug);
      if (dup && dup.id !== vendorId) {
        res.status(409).json({ error: 'Slug already in use by another vendor.' });
        return;
      }
    }

    const updated = await updateVendor(vendorId, (v) => {
      const nextSlug = body.slug
        ? body.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-')
        : v.slug;
      const nextModules = body.entitlements?.sidebarModules
        ? { ...v.entitlements.sidebarModules, ...body.entitlements.sidebarModules }
        : v.entitlements.sidebarModules;

      return {
        ...v,
        slug: nextSlug,
        status: body.status ?? v.status,
        loginEmail: body.loginEmail ? body.loginEmail.trim().toLowerCase() : v.loginEmail,
        loginUsername: body.loginUsername ? body.loginUsername.trim().toLowerCase() : v.loginUsername,
        passwordHash: body.password ? hashPassword(body.password) : v.passwordHash,
        entitlements: {
          whatsappAlerts: body.entitlements?.whatsappAlerts ?? v.entitlements.whatsappAlerts,
          emailAlerts: body.entitlements?.emailAlerts ?? v.entitlements.emailAlerts,
          collectPhone: body.entitlements?.collectPhone ?? v.entitlements.collectPhone,
          collectEmail: body.entitlements?.collectEmail ?? v.entitlements.collectEmail,
          sidebarModules: nextModules,
        },
        settings: {
          ...v.settings,
          restaurantName: body.restaurantName?.trim() || v.settings.restaurantName,
          cuisineType: body.cuisineType?.trim() || v.settings.cuisineType,
          phone: body.phone?.trim() || v.settings.phone,
          logoUrl:
            body.logoUrl !== undefined
              ? typeof body.logoUrl === 'string' && isSafeImageUrl(body.logoUrl)
                ? body.logoUrl.trim()
                : ''
              : v.settings.logoUrl,
        },
        updatedAt: new Date().toISOString(),
      };
    });

    if (!updated) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }

    broadcastEvent(
      { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
      ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
    );
    res.json({ vendor: updated });
  });

  app.delete('/api/admin/vendors/:vendorId', requireSuperAdmin, async (req, res) => {
    const removed = await deleteVendor(req.params.vendorId);
    if (!removed) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    broadcastEvent(
      { type: 'vendor:deleted', vendorId: removed.id, payload: { vendorId: removed.id } },
      ['admin']
    );
    res.json({ deleted: true });
  });

  app.get('/api/admin/vendors/:vendorId/tables', requireSuperAdmin, async (req, res) => {
    const vendor = await getVendorById(req.params.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const tables = await listTables(vendor.id);
    res.json({ vendor: sanitizeVendor(vendor), tables });
  });

  app.post('/api/admin/vendors/:vendorId/tables', requireSuperAdmin, async (req, res) => {
    const vendor = await getVendorById(req.params.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const { number, label, capacity, zone } = req.body as {
      number?: string;
      label?: string;
      capacity?: number;
      zone?: string;
    };
    if (!number?.trim()) {
      res.status(400).json({ error: 'Table number is required' });
      return;
    }
    const table: DiningTable = {
      id: `t-${vendor.id}-${Date.now().toString(36)}`,
      vendorId: vendor.id,
      number: number.trim().toUpperCase(),
      label: label?.trim() || `Table ${number.trim().toUpperCase()}`,
      capacity: Math.max(1, Number(capacity) || 4),
      zone: zone?.trim() || 'Main Hall',
      status: 'vacant',
      activeOrderIds: [],
    };
    await addTable(table);
    broadcastEvent({ type: 'table:updated', vendorId: vendor.id, payload: table }, [`vendor:${vendor.id}`]);
    res.status(201).json({ table });
  });

  // =========================================================================
  // QR CODE GENERATION ENDPOINT (Cached in-memory for instant bursts)
  // =========================================================================
  app.get('/api/qr/generate', async (req, res) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/'))) {
      res.status(400).json({ error: 'Valid target URL required' });
      return;
    }
    const cachedQr = qrDataUrlCache.get(url);
    if (cachedQr) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json({ dataUrl: cachedQr });
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 360,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      if (qrDataUrlCache.size >= 500) {
        const firstKey = qrDataUrlCache.keys().next().value;
        if (firstKey) qrDataUrlCache.delete(firstKey);
      }
      qrDataUrlCache.set(url, dataUrl);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json({ dataUrl });
    } catch {
      res.status(500).json({ error: 'Failed to generate QR image' });
    }
  });

  // =========================================================================
  // IMAGE OPTIMIZATION PROXY (resizes remote vendor images to WebP)
  // =========================================================================
  const imageCache = new Map<string, { buf: Buffer; bytes: number }>();
  const IMAGE_CACHE_MAX_BYTES = 48 * 1024 * 1024;
  let imageCacheBytes = 0;

  const isPrivateIp = (ip: string): boolean => {
    if (ip === '::1' || ip === '::') return true;
    if (ip.includes(':')) {
      const lower = ip.toLowerCase();
      if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
      if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7));
      return false; // global unicast IPv6
    }
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  };

  interface ResolvedImageSource {
    url: URL;
    address: string;
    family: number;
  }

  // Resolves the hostname once and requires EVERY returned address to be
  // public. The returned address is then pinned into the actual TCP/TLS
  // connection via a custom `lookup`, so DNS rebinding between validation
  // and connect cannot redirect the request to a private address.
  const resolveImageSource = async (raw: string): Promise<ResolvedImageSource | null> => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    if (url.port && url.port !== '80' && url.port !== '443') return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return null;
    }
    try {
      const results = await lookup(host, { all: true });
      if (!results.length || results.some((r) => isPrivateIp(r.address))) return null;
      return { url, address: results[0].address, family: results[0].family };
    } catch {
      return null;
    }
  };

  interface UpstreamResponse {
    status: number;
    location: string | null;
    contentType: string;
    contentLength: number;
    buf: Buffer | null;
  }

  const fetchImageOnce = (src: ResolvedImageSource): Promise<UpstreamResponse | null> =>
    new Promise((resolve) => {
      const transport = src.url.protocol === 'https:' ? https : http;
      const req = transport.get(
        src.url,
        {
          // Pin the connection to the exact address that passed validation.
          lookup: (_hostname, options, callback) => {
            if (options.all) {
              callback(null, [{ address: src.address, family: src.family }]);
            } else {
              callback(null, src.address, src.family);
            }
          },
          headers: { 'User-Agent': 'TableCraft-ImageProxy/1.0', Accept: 'image/*' },
          timeout: 8000,
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400) {
            res.resume();
            resolve({
              status,
              location: res.headers.location || null,
              contentType: '',
              contentLength: 0,
              buf: null,
            });
            return;
          }
          if (status !== 200) {
            res.resume();
            resolve(null);
            return;
          }
          const contentType = String(res.headers['content-type'] || '')
            .split(';')[0]
            .trim()
            .toLowerCase();
          const contentLength = Number(res.headers['content-length'] || 0);
          if (
            !['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'].includes(contentType) ||
            contentLength > 15 * 1024 * 1024
          ) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks: Buffer[] = [];
          let received = 0;
          let settled = false;
          const finish = (value: UpstreamResponse | null) => {
            if (settled) return;
            settled = true;
            resolve(value);
          };
          res.on('data', (chunk: Buffer) => {
            received += chunk.length;
            if (received > 15 * 1024 * 1024) {
              req.destroy();
              finish(null);
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () =>
            finish({ status, location: null, contentType, contentLength, buf: Buffer.concat(chunks) })
          );
          res.on('error', () => finish(null));
        }
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
    });

  const fetchImageBuffer = async (startUrl: URL): Promise<Buffer | null> => {
    let current = startUrl.toString();
    for (let hop = 0; hop <= 3; hop++) {
      const src = await resolveImageSource(current);
      if (!src) return null;
      const upstream = await fetchImageOnce(src);
      if (!upstream) return null;
      if (upstream.status >= 300 && upstream.status < 400) {
        if (!upstream.location) return null;
        current = new URL(upstream.location, src.url).toString();
        continue;
      }
      return upstream.buf;
    }
    return null;
  };

  app.get('/api/img', async (req, res) => {
    const src = typeof req.query.src === 'string' ? req.query.src : '';
    const width = Math.min(2048, Math.max(64, Number(req.query.w) || 800));
    const quality = Math.min(90, Math.max(40, Number(req.query.q) || 72));
    if (!src) {
      res.status(400).json({ error: 'src is required' });
      return;
    }
    const initial = await resolveImageSource(src);
    if (!initial) {
      res.status(400).json({ error: 'Invalid image URL' });
      return;
    }

    const cacheKey = `${src}|${width}|${quality}`;
    const cached = imageCache.get(cacheKey);
    if (cached) {
      imageCache.delete(cacheKey);
      imageCache.set(cacheKey, cached);
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(cached.buf);
      return;
    }

    try {
      const upstreamBuf = await fetchImageBuffer(initial.url);
      if (!upstreamBuf) {
        res.redirect(302, src);
        return;
      }
      const sharp = (await import('sharp')).default;
      const out = await sharp(upstreamBuf, { limitInputPixels: 60_000_000 })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality })
        .toBuffer();

      while (imageCacheBytes + out.length > IMAGE_CACHE_MAX_BYTES && imageCache.size > 0) {
        const firstKey = imageCache.keys().next().value!;
        imageCacheBytes -= imageCache.get(firstKey)!.bytes;
        imageCache.delete(firstKey);
      }
      imageCache.set(cacheKey, { buf: out, bytes: out.length });
      imageCacheBytes += out.length;

      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(out);
    } catch {
      // Never break the menu: fall back to the original image URL.
      res.redirect(302, src);
    }
  });

  // =========================================================================
  // VENDOR PORTAL ROUTES (Strictly scoped by req.authUser.vendorId & module)
  // =========================================================================
  // Vendor-facing SaaS notifications (renewal/demo reminders). Strictly scoped
  // to the authenticated vendor — in-app channel only, never exposes
  // platform-admin data or other tenants' records.
  app.get('/api/vendor/saas-notifications', requireVendor, async (req: AuthedRequest, res) => {
    const notifications = await listSaasNotifications({
      vendorId: req.authUser!.vendorId!,
      channel: 'in_app',
      status: 'sent',
      limit: 50,
    });
    res.json({ notifications });
  });

  // Lightweight feature-usage ping for meaningful vendor-side actions that
  // have no dedicated mutation endpoint (e.g. opening analytics, QR download).
  app.post('/api/vendor/usage/ping', requireVendor, async (req: AuthedRequest, res) => {
    const { featureKey, action } = req.body as { featureKey?: string; action?: string };
    if (!featureKey || !/^[a-z][a-z0-9_]{0,49}$/.test(featureKey)) {
      res.status(400).json({ error: 'Valid featureKey is required.' });
      return;
    }
    void trackFeatureUsage(req.authUser!.vendorId, featureKey, typeof action === 'string' ? action : 'viewed');
    res.json({ ok: true });
  });

  // ---- Vendor upgrade recommendations (Module 9.5) — strictly own-vendor scoped ----
  app.get('/api/vendor/upgrade-recommendations', requireVendor, async (req: AuthedRequest, res) => {
    res.json(await listVendorRecommendations(req.authUser!.vendorId!));
  });

  app.post('/api/vendor/upgrade-recommendations/:id/dismiss', requireVendor, async (req: AuthedRequest, res) => {
    const ok = await dismissVendorRecommendation(req.authUser!.vendorId!, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Recommendation not found or already actioned.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Vendor-facing SaaS coupon validation (Module 9.7) ----
  // Read-only check — never redeems. Amount is derived server-side from the
  // plan's interval price; the vendor cannot supply arbitrary amounts.
  app.post('/api/vendor/coupons/validate', requireVendor, async (req: AuthedRequest, res) => {
    const { code, planId, billingInterval } = req.body as { code?: string; planId?: string; billingInterval?: string };
    if (!code?.trim()) {
      res.status(400).json({ error: 'Coupon code is required.' });
      return;
    }
    let amountPaise = 0;
    if (planId) {
      const plan = await getSubscriptionPlan(planId);
      const interval = (billingInterval || 'monthly') as BillingInterval;
      const price = plan?.prices?.[interval as keyof NonNullable<typeof plan>['prices']];
      amountPaise = Math.round((price || 0) * 100);
    }
    res.json({
      validation: await validateCoupon({
        code,
        vendorId: req.authUser!.vendorId!,
        planId,
        billingInterval,
        amountPaise,
      }),
    });
  });

  app.get('/api/vendor/coupons/redemptions', requireVendor, async (req: AuthedRequest, res) => {
    res.json({ redemptions: await listVendorCouponRedemptions(req.authUser!.vendorId!) });
  });

  app.get('/api/vendor/bootstrap', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await requestVendor(req, vendorId))!;
    const perms = await actorPermissions(req.authUser!);
    const can = (m: PermissionModuleKey, a: string) =>
      perms === 'owner' || (perms[m] || []).includes(a);

    // Optional pagination — defaults preserve the legacy response contract.
    const q = req.query as Record<string, string | undefined>;
    const intParam = (v: string | undefined, dflt: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : dflt;
    };
    const ordersLimit = intParam(q.ordersLimit, 250, 1000);
    const billsLimit = intParam(q.billsLimit, 250, 1000);
    const logsLimit = intParam(q.logsLimit, 200, 1000);
    const ordersBefore = q.ordersBefore;
    const billsBefore = q.billsBefore;
    const logsFrom = q.logsFrom;
    const logsTo = q.logsTo;

    // Optional module selection — comma-separated subset of:
    // orders, tables, menu, bills, customers, comms (templates+logs+campaigns).
    // vendor + subscription are always returned (layout core). Absent param =
    // legacy full payload for backward compatibility.
    const VENDOR_MODULES = ['orders', 'tables', 'menu', 'bills', 'customers', 'comms'] as const;
    type VendorModuleKey = (typeof VENDOR_MODULES)[number];
    const requestedModules = q.modules
      ? new Set(
          q.modules
            .split(',')
            .map((s) => s.trim())
            .filter((s): s is VendorModuleKey => (VENDOR_MODULES as readonly string[]).includes(s))
        )
      : null;
    const want = (m: VendorModuleKey) => requestedModules === null || requestedModules.has(m);

    const [tables, menuItems, orders, bills, customers, templates, logs, campaigns, subscription, usage] = await Promise.all([
      want('tables') && (can('tables_qr', 'view') || can('pos', 'view') || can('orders', 'view')) ? listTables(vendorId) : Promise.resolve([]),
      want('menu') && can('menu', 'view') ? listMenuItems(vendorId) : Promise.resolve([]),
      want('orders') && can('orders', 'view') ? listOrders(vendorId, ordersLimit, ordersBefore) : Promise.resolve([]),
      want('bills') && can('pos', 'view') ? listBills(vendorId, billsLimit, billsBefore) : Promise.resolve([]),
      want('customers') && can('crm', 'view') ? listCustomers(vendorId) : Promise.resolve([]),
      want('comms') && can('offers', 'view') ? listNotificationTemplates(vendorId) : Promise.resolve([]),
      // Bulk logs are only included in the legacy (unfiltered) bootstrap
      // response. Module-scoped clients page them via
      // /api/vendor/notification-logs instead.
      want('comms') && requestedModules === null && can('offers', 'view')
        ? listNotificationLogs(vendorId, logsLimit, logsFrom, logsTo)
        : Promise.resolve([]),
      want('comms') && can('offers', 'view') ? listCampaigns(vendorId) : Promise.resolve([]),
      getVendorSubscription(vendorId),
      getVendorUsageSummary(vendorId),
    ]);

    const eff = await resolveEffectiveEntitlements(vendor);
    const plan = eff.planId ? await getSubscriptionPlan(eff.planId) : undefined;

    res.json({
      vendor: sanitizeVendor(vendor),
      subscription: {
        mode: eff.mode,
        status: eff.status,
        planId: eff.planId,
        planName: eff.planName || plan?.name,
        isTrial: eff.isTrial,
        isDemo: eff.isDemo,
        daysRemaining: eff.daysRemaining,
        currentPeriodEnd: subscription?.currentPeriodEnd,
        trialEndsAt: subscription?.trialEndsAt,
        demoExpiresAt: subscription?.demoExpiresAt,
        billingInterval: subscription?.billingInterval,
        limits: eff.limits,
        usage,
      },
      // Module keys are only present when requested (or when no `modules`
      // filter was given — the legacy full response).
      ...(requestedModules === null || want('tables') ? { tables } : {}),
      ...(requestedModules === null || want('menu') ? { menuItems } : {}),
      ...(requestedModules === null || want('orders') ? { orders } : {}),
      ...(requestedModules === null || want('bills') ? { bills } : {}),
      ...(requestedModules === null || want('customers') ? { customers } : {}),
      ...(requestedModules === null || want('comms')
        ? {
            templates,
            campaigns,
            // `logs` only exists in the legacy full response; module clients
            // use the paginated /api/vendor/notification-logs endpoint.
            ...(requestedModules === null ? { logs } : {}),
          }
        : {}),
    });
  });

  // Paginated notification delivery log — used by the Campaigns page.
  app.get('/api/vendor/notification-logs', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    if (!(await staffHasPermission(req.authUser!, 'offers', 'view'))) {
      res.status(403).json({ error: 'You do not have "view" permission for Offers & Campaigns.', code: 'PERMISSION_DENIED' });
      return;
    }

    const q = req.query as Record<string, string | undefined>;
    const intParam = (v: string | undefined, dflt: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : dflt;
    };
    const page = intParam(q.page, 1, 100000);
    const limit = intParam(q.limit, 20, 100);

    const channel = q.channel === 'whatsapp' || q.channel === 'email' ? q.channel : undefined;
    const LOG_STATUSES = ['sent', 'skipped_admin_disabled', 'skipped_vendor_disabled', 'failed'] as const;
    const status = LOG_STATUSES.includes(q.status as (typeof LOG_STATUSES)[number])
      ? (q.status as (typeof LOG_STATUSES)[number])
      : undefined;
    const search = typeof q.search === 'string' ? q.search.slice(0, 100) : undefined;

    const { logs, total } = await listNotificationLogsPage(vendorId, {
      page,
      limit,
      channel,
      status,
      search,
      from: q.from,
      to: q.to,
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  });

  // =========================================================================
  // VENDOR ANALYTICS & REPORTS — server-side MongoDB aggregation.
  // Every pipeline is scoped by req.authUser.vendorId; date ranges are
  // validated (finite, from < to, ~10y cap) and pagination is bounded.
  // =========================================================================
  app.get('/api/vendor/analytics', requireVendorPermission('analytics', 'view', 'analytics'), async (req: AuthedRequest, res) => {
    try {
      const range = parseRange(req.query.from, req.query.to);
      if (!range) {
        res.status(400).json({ error: 'A valid date range (from < to) is required.' });
        return;
      }
      const compare = req.query.compare === '1' || req.query.compare === 'true';
      res.json(await getVendorAnalytics(req.authUser!.vendorId!, range, req.query.tz, compare));
    } catch (err) {
      console.error('Vendor analytics failed:', err);
      res.status(500).json({ error: 'Failed to compute analytics.' });
    }
  });

  app.get('/api/vendor/reports/:report', requireVendorPermission('analytics', 'view', 'analytics'), async (req: AuthedRequest, res) => {
    try {
      const report = String(req.params.report || '');
      const KNOWN = new Set(['orders', 'bills', 'products', 'categories', 'hourly']);
      if (!KNOWN.has(report)) {
        res.status(404).json({ error: 'Unknown report type.' });
        return;
      }
      const parsed = parseReportQuery(req.query as Record<string, unknown>);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      // Full-filter exports require the analytics:export permission.
      if (parsed.exportAll && !(await staffHasPermission(req.authUser!, 'analytics', 'export'))) {
        res.status(403).json({ error: 'You do not have "export" permission for Analytics.', code: 'PERMISSION_DENIED' });
        return;
      }
      const vendorId = req.authUser!.vendorId!;

      if (report === 'orders' || report === 'bills') {
        const result =
          report === 'orders'
            ? await queryOrdersReport(vendorId, parsed)
            : await queryBillsReport(vendorId, parsed);
        res.json({
          items: result.items,
          total: result.total,
          page: parsed.page,
          limit: parsed.limit,
          summary: result.summary,
          exported: parsed.exportAll,
          truncated: parsed.exportAll && result.total > result.items.length,
        });
        return;
      }

      const rows =
        report === 'products'
          ? await queryProductsReport(vendorId, parsed)
          : report === 'categories'
            ? await queryCategoriesReport(vendorId, parsed)
            : await queryHourlyReport(vendorId, parsed);
      res.json({ rows, count: rows.length });
    } catch (err) {
      console.error(`Vendor report "${req.params.report}" failed:`, err);
      res.status(500).json({ error: 'Failed to generate report.' });
    }
  });

  // --- Vendor Settings & Branding ---
  app.put('/api/vendor/settings', requireVendorPermission('settings', 'edit', 'settings'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as Partial<Vendor['settings']>;

    if (
      !isSafeImageUrl(body.logoUrl) ||
      !isSafeImageUrl(body.heroBannerUrl) ||
      !isSafeImageUrl(body.seo?.ogImageUrl) ||
      !isSafeImageUrl(body.offerPopup?.imageUrl)
    ) {
      res.status(400).json({ error: 'Invalid image URL protocol.' });
      return;
    }
    if (body.seo?.canonicalUrl && !isSafeExternalUrl(body.seo.canonicalUrl)) {
      res.status(400).json({ error: 'Canonical URL must start with http:// or https://.' });
      return;
    }

    const updated = await updateVendor(vendorId, (v) => {
      const curOrderTypes = v.settings.orderTypes || defaultOrderTypes();
      const curPaymentMethods = v.settings.paymentMethods || defaultPaymentMethods();
      const curSeo =
        v.settings.seo ||
        defaultVendorSeo(
          v.settings.restaurantName,
          v.settings.cuisineType,
          v.settings.tagline,
          v.settings.heroBannerUrl
        );

      const nextOrderTypes = body.orderTypes
        ? {
            dineIn: Boolean(body.orderTypes.dineIn),
            takeaway: Boolean(body.orderTypes.takeaway),
            delivery: Boolean(body.orderTypes.delivery),
            deliveryFee: Math.max(0, Number(body.orderTypes.deliveryFee) || 0),
            freeDeliveryAbove: Math.max(0, Number(body.orderTypes.freeDeliveryAbove) || 0),
            estimatedPickupMins: Math.max(1, Number(body.orderTypes.estimatedPickupMins) || 15),
            estimatedDeliveryMins: Math.max(5, Number(body.orderTypes.estimatedDeliveryMins) || 35),
          }
        : curOrderTypes;

      if (!nextOrderTypes.dineIn && !nextOrderTypes.takeaway && !nextOrderTypes.delivery) {
        nextOrderTypes.dineIn = true;
      }

      const rawProvider = body.paymentMethods?.gatewayProvider;
      const gatewayProvider: PaymentGatewayProvider =
        rawProvider === 'razorpay' || rawProvider === 'stripe' || rawProvider === 'built_in' || rawProvider === 'auto'
          ? rawProvider
          : curPaymentMethods.gatewayProvider || 'auto';

      const nextPaymentMethods = body.paymentMethods
        ? {
            cash: Boolean(body.paymentMethods.cash),
            card: Boolean(body.paymentMethods.card),
            upi: Boolean(body.paymentMethods.upi),
            upiId: body.paymentMethods.upiId !== undefined ? body.paymentMethods.upiId.trim() : curPaymentMethods.upiId,
            gatewayProvider,
          }
        : curPaymentMethods;

      if (!nextPaymentMethods.cash && !nextPaymentMethods.card && !nextPaymentMethods.upi) {
        nextPaymentMethods.cash = true;
      }

      const nextSeo: SeoConfig = body.seo
        ? {
            metaTitle: body.seo.metaTitle?.trim() || curSeo.metaTitle,
            metaDescription: body.seo.metaDescription?.trim() || curSeo.metaDescription,
            keywords: body.seo.keywords !== undefined ? body.seo.keywords.trim() : curSeo.keywords,
            ogTitle: body.seo.ogTitle?.trim() || body.seo.metaTitle?.trim() || curSeo.ogTitle,
            ogDescription:
              body.seo.ogDescription?.trim() || body.seo.metaDescription?.trim() || curSeo.ogDescription,
            ogImageUrl: body.seo.ogImageUrl !== undefined ? body.seo.ogImageUrl.trim() : curSeo.ogImageUrl,
            canonicalUrl:
              body.seo.canonicalUrl !== undefined ? body.seo.canonicalUrl.trim() : curSeo.canonicalUrl || '',
            robotsIndex: body.seo.robotsIndex !== undefined ? Boolean(body.seo.robotsIndex) : curSeo.robotsIndex,
            structuredDataEnabled:
              body.seo.structuredDataEnabled !== undefined
                ? Boolean(body.seo.structuredDataEnabled)
                : curSeo.structuredDataEnabled,
          }
        : curSeo;

      return {
        ...v,
        settings: {
          ...v.settings,
          restaurantName: body.restaurantName?.trim() || v.settings.restaurantName,
          logoUrl: body.logoUrl !== undefined ? body.logoUrl.trim() : v.settings.logoUrl,
          tagline: body.tagline !== undefined ? body.tagline.trim() : v.settings.tagline,
          cuisineType: body.cuisineType !== undefined ? body.cuisineType.trim() : v.settings.cuisineType,
          phone: body.phone !== undefined ? body.phone.trim() : v.settings.phone,
          supportEmail: body.supportEmail !== undefined ? body.supportEmail.trim() : v.settings.supportEmail,
          address: body.address !== undefined ? body.address.trim() : v.settings.address,
          gstin: body.gstin !== undefined ? body.gstin.trim() : v.settings.gstin,
          currencySymbol: body.currencySymbol !== undefined ? body.currencySymbol.trim() || '₹' : v.settings.currencySymbol,
          taxPercentage:
            body.taxPercentage !== undefined ? Math.max(0, Math.min(30, Number(body.taxPercentage) || 0)) : v.settings.taxPercentage,
          primaryColor: body.primaryColor || v.settings.primaryColor,
          secondaryColor: body.secondaryColor || v.settings.secondaryColor,
          themeMode: body.themeMode === 'dark' || body.themeMode === 'light' ? body.themeMode : v.settings.themeMode,
          heroBannerUrl: body.heroBannerUrl !== undefined ? body.heroBannerUrl.trim() : v.settings.heroBannerUrl,
          openingHours: body.openingHours !== undefined ? body.openingHours.trim() : v.settings.openingHours,
          vendorWhatsappEnabled:
            body.vendorWhatsappEnabled !== undefined && v.entitlements.whatsappAlerts
              ? Boolean(body.vendorWhatsappEnabled)
              : v.settings.vendorWhatsappEnabled,
          vendorEmailEnabled:
            body.vendorEmailEnabled !== undefined && v.entitlements.emailAlerts
              ? Boolean(body.vendorEmailEnabled)
              : v.settings.vendorEmailEnabled,
          orderTypes: nextOrderTypes,
          paymentMethods: nextPaymentMethods,
          seo: nextSeo,
          menuCategories: Array.isArray(body.menuCategories)
            ? Array.from(
                new Set(
                  body.menuCategories
                    .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
                    .map((c) => c.trim())
                )
              )
            : v.settings.menuCategories || [],
          specialOffers:
            body.specialOffers !== undefined
              ? sanitizeSpecialOffers(body.specialOffers)
              : v.settings.specialOffers || defaultVendorOffers(v.settings.restaurantName, v.slug),
          offerPopup:
            body.offerPopup !== undefined
              ? sanitizeOfferPopup(
                  body.offerPopup,
                  v.settings.offerPopup ||
                    defaultVendorOfferPopup(v.settings.restaurantName, v.slug, v.settings.heroBannerUrl)
                )
              : v.settings.offerPopup ||
                defaultVendorOfferPopup(v.settings.restaurantName, v.slug, v.settings.heroBannerUrl),
        },
        updatedAt: new Date().toISOString(),
      };
    });

    if (!updated) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }

    void trackFeatureUsage(vendorId, 'advanced_settings', 'updated');
    broadcastEvent(
      { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
      ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
    );
    res.json({ vendor: updated });
  });

  // =========================================================================
  // LOGIN PAGE BRANDING — VENDOR (tenant scope)
  // Each vendor customizes ONLY their own tenant login branding. Published
  // config lives on vendor.settings.loginBranding; drafts live in the
  // dedicated loginbrandingdrafts collection keyed by `vendor:<vendorId>`.
  // =========================================================================
  const vendorLoginScope = (vendorId: string) => `vendor:${vendorId}` as const;

  async function publishVendorLoginBranding(
    vendorId: string,
    content: LoginBrandingContent
  ): Promise<Vendor | null> {
    const updated = await updateVendor(vendorId, (v) => {
      const settings = { ...v.settings };
      if (hasOwnBranding(content)) {
        settings.loginBranding = { ...content, publishedAt: new Date().toISOString() };
      } else {
        delete settings.loginBranding;
      }
      return { ...v, settings, updatedAt: new Date().toISOString() };
    });
    if (updated) {
      await deleteLoginBrandingDraft(vendorLoginScope(vendorId));
      broadcastEvent(
        { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
        ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
      );
    }
    return updated;
  }

  app.get(
    '/api/vendor/login-branding',
    requireVendorPermission('settings', 'view', 'settings'),
    async (req: AuthedRequest, res) => {
      const vendorId = req.authUser!.vendorId!;
      const [vendor, platformSettings] = await Promise.all([
        requestVendor(req, vendorId),
        getPlatformSettings(),
      ]);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      const published = vendor.settings.loginBranding || null;
      const draftDoc = await getLoginBrandingDraft(vendorLoginScope(vendorId));
      const draft = (draftDoc?.draft as LoginBrandingContent | undefined) || null;
      // Effective preview for the editor: defaults <- platform <- vendor published <- draft.
      const effective = mergeLoginBranding(
        defaultLoginBranding(),
        platformSettings.loginBranding || null,
        published,
        draft
      );
      const out: LoginBrandingSettingsResponse = { published, draft, effective };
      res.json(out);
    }
  );

  app.put(
    '/api/vendor/login-branding',
    requireVendorPermission('settings', 'edit', 'settings'),
    async (req: AuthedRequest, res) => {
      const vendorId = req.authUser!.vendorId!;
      const body = req.body as { branding?: unknown; publish?: boolean };
      const content = sanitizeLoginBrandingContent(body?.branding);
      if (body?.publish) {
        const updated = await publishVendorLoginBranding(vendorId, content);
        if (!updated) {
          res.status(404).json({ error: 'Vendor not found' });
          return;
        }
        const [platformSettings, draftDoc] = await Promise.all([
          getPlatformSettings(),
          getLoginBrandingDraft(vendorLoginScope(vendorId)),
        ]);
        res.json({
          published: updated.settings.loginBranding || null,
          draft: (draftDoc?.draft as LoginBrandingContent | undefined) || null,
          effective: mergeLoginBranding(
            defaultLoginBranding(),
            platformSettings.loginBranding || null,
            updated.settings.loginBranding || null
          ),
        } satisfies LoginBrandingSettingsResponse);
        return;
      }
      await saveLoginBrandingDraft(vendorLoginScope(vendorId), 'vendor', vendorId, content);
      const [vendor, platformSettings] = await Promise.all([
        requestVendor(req, vendorId),
        getPlatformSettings(),
      ]);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      const draftDoc = await getLoginBrandingDraft(vendorLoginScope(vendorId));
      res.json({
        published: vendor.settings.loginBranding || null,
        draft: (draftDoc?.draft as LoginBrandingContent | undefined) || null,
        effective: mergeLoginBranding(
          defaultLoginBranding(),
          platformSettings.loginBranding || null,
          vendor.settings.loginBranding || null,
          (draftDoc?.draft as LoginBrandingContent | undefined) || null
        ),
      } satisfies LoginBrandingSettingsResponse);
    }
  );

  app.post(
    '/api/vendor/login-branding/publish',
    requireVendorPermission('settings', 'edit', 'settings'),
    async (req: AuthedRequest, res) => {
      const vendorId = req.authUser!.vendorId!;
      const body = req.body as { branding?: unknown } | undefined;
      let content: LoginBrandingContent | null = null;
      if (body && body.branding !== undefined) {
        content = sanitizeLoginBrandingContent(body.branding);
      } else {
        const draftDoc = await getLoginBrandingDraft(vendorLoginScope(vendorId));
        if (draftDoc?.draft) content = draftDoc.draft as LoginBrandingContent;
      }
      if (!content) {
        res.status(400).json({ error: 'No login branding draft to publish.' });
        return;
      }
      const updated = await publishVendorLoginBranding(vendorId, content);
      if (!updated) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      const platformSettings = await getPlatformSettings();
      res.json({
        published: updated.settings.loginBranding || null,
        draft: null,
        effective: mergeLoginBranding(
          defaultLoginBranding(),
          platformSettings.loginBranding || null,
          updated.settings.loginBranding || null
        ),
      } satisfies LoginBrandingSettingsResponse);
    }
  );

  app.post(
    '/api/vendor/login-branding/restore',
    requireVendorPermission('settings', 'edit', 'settings'),
    async (req: AuthedRequest, res) => {
      const vendorId = req.authUser!.vendorId!;
      const updated = await updateVendor(vendorId, (v) => {
        const settings = { ...v.settings };
        delete settings.loginBranding;
        return { ...v, settings, updatedAt: new Date().toISOString() };
      });
      if (!updated) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      await deleteLoginBrandingDraft(vendorLoginScope(vendorId));
      broadcastEvent(
        { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
        ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
      );
      const [platformSettings, draftDoc] = await Promise.all([
        getPlatformSettings(),
        getLoginBrandingDraft(vendorLoginScope(vendorId)),
      ]);
      res.json({
        published: null,
        draft: null,
        effective: mergeLoginBranding(
          defaultLoginBranding(),
          platformSettings.loginBranding || null,
          null,
          (draftDoc?.draft as LoginBrandingContent | undefined) || null
        ),
      } satisfies LoginBrandingSettingsResponse);
    }
  );

  // --- Dedicated Special Offers & Promotional Popup Management ---
  app.put('/api/vendor/offers', requireVendorPermission('offers', 'edit', 'offers'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as { specialOffers?: unknown; offerPopup?: unknown };
    const popupImageUrl =
      body.offerPopup && typeof body.offerPopup === 'object'
        ? (body.offerPopup as { imageUrl?: string }).imageUrl
        : undefined;
    if (!isSafeImageUrl(popupImageUrl)) {
      res.status(400).json({ error: 'Invalid offer popup image URL protocol.' });
      return;
    }

    const updated = await updateVendor(vendorId, (v) => ({
      ...v,
      settings: {
        ...v.settings,
        specialOffers:
          body.specialOffers !== undefined
            ? sanitizeSpecialOffers(body.specialOffers)
            : v.settings.specialOffers || defaultVendorOffers(v.settings.restaurantName, v.slug),
        offerPopup:
          body.offerPopup !== undefined
            ? sanitizeOfferPopup(
                body.offerPopup,
                v.settings.offerPopup ||
                  defaultVendorOfferPopup(v.settings.restaurantName, v.slug, v.settings.heroBannerUrl)
              )
            : v.settings.offerPopup ||
              defaultVendorOfferPopup(v.settings.restaurantName, v.slug, v.settings.heroBannerUrl),
      },
      updatedAt: new Date().toISOString(),
    }));

    if (!updated) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }

    void trackFeatureUsage(vendorId, 'coupon_management', 'updated');
    void trackFeatureUsage(vendorId, 'promotional_offers', 'updated');
    broadcastEvent(
      { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
      ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
    );
    res.json({ vendor: updated });
  });

  // Tenant-scoped offer redemption stats + history (vendor's own offers and
  // redemptions at their restaurant, including platform offers used there).
  app.get('/api/vendor/offers/stats', requireVendorPermission('offers', 'view', 'offers'), async (req: AuthedRequest, res) => {
    const vendor = await requestVendor(req, req.authUser!.vendorId!);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const stats = await buildOfferStatsForVendor(vendor);
    res.json({ stats });
  });

  app.get('/api/vendor/offers/redemptions', requireVendorPermission('offers', 'view', 'offers'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const offerKey = typeof req.query.offerKey === 'string' ? req.query.offerKey : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : undefined;
    const status =
      req.query.status === 'redeemed' ||
      req.query.status === 'reserved' ||
      req.query.status === 'voided' ||
      req.query.status === 'released'
        ? req.query.status
        : undefined;
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query.pageSize) || 20)));
    const { redemptions, total } = await listOfferRedemptions({
      vendorId,
      offerKey,
      search,
      status,
      skip: (page - 1) * pageSize,
      limit: pageSize,
    });
    res.json({ redemptions, total, page, pageSize });
  });

  // --- Separate Menu Category Management ---
  app.post('/api/vendor/categories', requireVendorPermission('categories', 'create', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const { name } = req.body as { name?: string };
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const vendor = await requestVendor(req, vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const items = await listMenuItems(vendorId);
    const currentCats = Array.from(
      new Set([
        ...(vendor.settings.menuCategories || []),
        ...items.map((m) => m.category.trim()).filter(Boolean),
      ])
    );
    if (currentCats.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      res.status(409).json({ error: `Category "${clean}" already exists.` });
      return;
    }
    const nextCats = [...currentCats, clean];
    const updated = await updateVendor(vendorId, (v) => ({
      ...v,
      settings: {
        ...v.settings,
        menuCategories: nextCats,
      },
      updatedAt: new Date().toISOString(),
    }));
    if (updated) {
      broadcastEvent(
        { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
        [`vendor:${updated.id}`, `public:${updated.slug}`]
      );
    }
    void trackFeatureUsage(vendorId, 'menu_management', 'category_created');
    res.status(201).json({ categories: nextCats, vendor: updated });
  });

  app.delete('/api/vendor/categories/:name', requireVendorPermission('categories', 'delete', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const targetName = decodeURIComponent(req.params.name || '').trim();
    if (!targetName) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const vendor = await requestVendor(req, vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const items = await listMenuItems(vendorId);
    const currentCats = Array.from(
      new Set([
        ...(vendor.settings.menuCategories || []),
        ...items.map((m) => m.category.trim()).filter(Boolean),
      ])
    );
    let nextCats = currentCats.filter((c) => c.toLowerCase() !== targetName.toLowerCase());

    const affected = items.filter((m) => m.category.trim().toLowerCase() === targetName.toLowerCase());
    if (affected.length > 0) {
      const fallbackCat = nextCats[0] || 'General';
      if (!nextCats.includes(fallbackCat)) nextCats = [...nextCats, fallbackCat];
      for (const dish of affected) {
        const updatedItem = await updateMenuItem(vendorId, dish.id, (m) => ({ ...m, category: fallbackCat }));
        if (updatedItem) {
          broadcastEvent(
            { type: 'menu:updated', vendorId, vendorSlug: vendor.slug, payload: { action: 'updated', item: updatedItem } },
            [`vendor:${vendorId}`, `public:${vendor.slug}`]
          );
        }
      }
    }

    const updated = await updateVendor(vendorId, (v) => ({
      ...v,
      settings: {
        ...v.settings,
        menuCategories: nextCats,
      },
      updatedAt: new Date().toISOString(),
    }));
    if (updated) {
      broadcastEvent(
        { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
        [`vendor:${updated.id}`, `public:${updated.slug}`]
      );
    }
    void trackFeatureUsage(vendorId, 'menu_management', 'category_deleted');
    res.json({ deleted: true, categories: nextCats, vendor: updated });
  });

  // --- Menu Management ---
  app.get('/api/vendor/menu', requireVendorPermission('menu', 'view', 'menu'), async (req: AuthedRequest, res) => {
    const items = await listMenuItems(req.authUser!.vendorId!);
    res.json({ menuItems: items });
  });

  app.post('/api/vendor/menu', requireVendorPermission('menu', 'create', 'menu'), planLimitGuard('menu_items'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as Partial<MenuItem>;
    // Combo-only components are always single products — they exist solely
    // to be bundled inside combos and never sell standalone.
    const nextProductType =
      body.productType === 'combo' && body.availabilityType !== 'combo_only' ? 'combo' : 'single';
    const nextAvailabilityType = body.availabilityType === 'combo_only' ? 'combo_only' : 'common';
    // The individual price is mandatory for anything sold standalone
    // (combos + common products) but optional for combo-only components.
    const priceRequired = nextProductType === 'combo' || nextAvailabilityType === 'common';
    const priceProvided = typeof body.price === 'number' && Number.isFinite(body.price);
    if (!body.name?.trim() || !body.category?.trim() || (priceRequired && !priceProvided)) {
      res.status(400).json({
        error: priceRequired
          ? 'Dish name, category, and numeric price are required.'
          : 'Dish name and category are required.',
      });
      return;
    }
    if (body.price !== undefined && body.price !== null && !priceProvided) {
      res.status(400).json({ error: 'Price must be a valid number.' });
      return;
    }
    if (!isSafeImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }

    const item: MenuItem = {
      id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      vendorId,
      name: body.name.trim(),
      description: body.description?.trim() || '',
      category: body.category.trim(),
      price: priceProvided ? Math.max(0, Number(body.price)) : null,
      dietary: (['veg', 'non_veg', 'vegan', 'gluten_free'].includes(body.dietary || '')
        ? body.dietary
        : 'veg') as DietaryType,
      dietaryTags: sanitizeDietaryTags(body.dietaryTags),
      imageUrl: body.imageUrl?.trim() || '',
      available: body.available ?? true,
      prepTimeMins: Math.max(1, Number(body.prepTimeMins) || 10),
      modifiers: Array.isArray(body.modifiers)
        ? body.modifiers
            .filter((m) => m.name?.trim())
            .map((m, idx) => ({
              id: m.id || `mod-${Date.now()}-${idx}`,
              name: m.name.trim(),
              price: Math.max(0, Number(m.price) || 0),
            }))
        : [],
      rating: sanitizeDishRating(body.rating),
      review: sanitizeReviewText(body.review),
      badge: typeof body.badge === 'string' ? body.badge.trim().slice(0, 30) || undefined : undefined,
      productType: nextProductType,
      availabilityType: nextAvailabilityType,
      comboItems: [],
    };
    if (item.productType === 'combo') {
      const comboRes = await sanitizeComboComponents(vendorId, body.comboItems);
      if ('error' in comboRes) {
        res.status(400).json({ error: comboRes.error });
        return;
      }
      item.comboItems = comboRes.items;
    }
    await addMenuItem(item);
    let vendor = (await requestVendor(req, vendorId))!;
    const existingCats = vendor.settings.menuCategories || [];
    if (!existingCats.some((c) => c.toLowerCase() === item.category.toLowerCase())) {
      const updatedV = await updateVendor(vendorId, (v) => ({
        ...v,
        settings: {
          ...v.settings,
          menuCategories: [...(v.settings.menuCategories || []), item.category],
        },
        updatedAt: new Date().toISOString(),
      }));
      if (updatedV) {
        vendor = updatedV;
        broadcastEvent(
          { type: 'vendor:updated', vendorId, vendorSlug: vendor.slug, payload: vendor },
          [`vendor:${vendorId}`, `public:${vendor.slug}`]
        );
      }
    }
    broadcastEvent(
      { type: 'menu:updated', vendorId, vendorSlug: vendor.slug, payload: { action: 'created', item } },
      [`vendor:${vendorId}`, `public:${vendor.slug}`]
    );
    void trackFeatureUsage(vendorId, 'menu_management', 'created');
    void trackFeatureUsage(vendorId, 'product_management', 'created');
    res.status(201).json({ item });
  });

  app.patch('/api/vendor/menu/:itemId', requireVendorPermission('menu', 'edit', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as Partial<MenuItem>;
    if (!isSafeImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    // Resolve combo state before mutating: a product can switch between
    // single and combo; components are re-validated against the live menu.
    const nextProductType =
      body.productType !== undefined ? (body.productType === 'combo' ? 'combo' : 'single') : undefined;
    const existing = await listMenuItems(vendorId).then((items) => items.find((i) => i.id === req.params.itemId));
    if (!existing) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    const effectiveType = nextProductType ?? existing.productType ?? 'single';
    // A product referenced as a combo component cannot itself become a combo
    // (no nested combos — sanitizeComboComponents enforces this at write time).
    if (effectiveType === 'combo' && (existing.productType || 'single') !== 'combo') {
      const all = await listMenuItems(vendorId);
      const usedBy = all
        .filter(
          (m) =>
            m.id !== req.params.itemId &&
            (m.productType || 'single') === 'combo' &&
            (m.comboItems || []).some((c) => c.menuItemId === req.params.itemId)
        )
        .map((m) => m.name);
      if (usedBy.length > 0) {
        res.status(400).json({
          error: `This product is used inside combo(s): ${usedBy.join(', ')}. Remove it from those combos first.`,
        });
        return;
      }
    }
    let nextComboItems = existing.comboItems || [];
    if (nextProductType === 'single') {
      nextComboItems = [];
    } else if (effectiveType === 'combo' && body.comboItems !== undefined) {
      const comboRes = await sanitizeComboComponents(vendorId, body.comboItems, req.params.itemId);
      if ('error' in comboRes) {
        res.status(400).json({ error: comboRes.error });
        return;
      }
      nextComboItems = comboRes.items;
    } else if (effectiveType === 'combo' && nextProductType === 'combo' && !nextComboItems.length) {
      res.status(400).json({ error: 'A combo product needs at least one component item.' });
      return;
    }

    const nextAvailabilityType =
      effectiveType === 'combo'
        ? 'common'
        : body.availabilityType !== undefined
          ? body.availabilityType === 'combo_only'
            ? 'combo_only'
            : 'common'
          : existing.availabilityType || 'common';

    // Price: required for combos and common products; optional (nullable)
    // only for combo-only components. `null` explicitly clears the price.
    let nextPrice = existing.price ?? null;
    if (body.price === null) {
      if (effectiveType === 'combo' || nextAvailabilityType !== 'combo_only') {
        res.status(400).json({ error: 'Individual price can only be cleared for combo components.' });
        return;
      }
      nextPrice = null;
    } else if (body.price !== undefined) {
      if (typeof body.price !== 'number' || !Number.isFinite(body.price)) {
        res.status(400).json({ error: 'Price must be a valid number.' });
        return;
      }
      nextPrice = Math.max(0, body.price);
    }
    if ((effectiveType === 'combo' || nextAvailabilityType === 'common') && nextPrice == null) {
      res.status(400).json({ error: 'A price is required for products sold on the menu.' });
      return;
    }

    const updated = await updateMenuItem(vendorId, req.params.itemId, (m) => ({
      ...m,
      name: body.name?.trim() || m.name,
      description: body.description !== undefined ? body.description.trim() : m.description,
      category: body.category?.trim() || m.category,
      price: nextPrice,
      dietary: (body.dietary as DietaryType) || m.dietary,
      dietaryTags:
        body.dietaryTags !== undefined ? sanitizeDietaryTags(body.dietaryTags) : m.dietaryTags || [],
      imageUrl: body.imageUrl !== undefined ? body.imageUrl.trim() : m.imageUrl,
      available: body.available !== undefined ? Boolean(body.available) : m.available,
      prepTimeMins: typeof body.prepTimeMins === 'number' ? Math.max(1, body.prepTimeMins) : m.prepTimeMins,
      modifiers: Array.isArray(body.modifiers)
        ? body.modifiers.map((mod, idx) => ({
            id: mod.id || `mod-${Date.now()}-${idx}`,
            name: mod.name.trim(),
            price: Math.max(0, Number(mod.price) || 0),
          }))
        : m.modifiers,
      rating: body.rating !== undefined ? sanitizeDishRating(body.rating) : m.rating,
      review: body.review !== undefined ? sanitizeReviewText(body.review) : m.review,
      badge: body.badge !== undefined ? (typeof body.badge === 'string' ? body.badge.trim().slice(0, 30) || undefined : undefined) : m.badge,
      productType: effectiveType,
      availabilityType: nextAvailabilityType,
      comboItems: nextComboItems,
    }));
    if (!updated) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    let vendor = (await requestVendor(req, vendorId))!;
    const existingCats = vendor.settings.menuCategories || [];
    if (!existingCats.some((c) => c.toLowerCase() === updated.category.toLowerCase())) {
      const updatedV = await updateVendor(vendorId, (v) => ({
        ...v,
        settings: {
          ...v.settings,
          menuCategories: [...(v.settings.menuCategories || []), updated.category],
        },
        updatedAt: new Date().toISOString(),
      }));
      if (updatedV) {
        vendor = updatedV;
        broadcastEvent(
          { type: 'vendor:updated', vendorId, vendorSlug: vendor.slug, payload: vendor },
          [`vendor:${vendorId}`, `public:${vendor.slug}`]
        );
      }
    }
    broadcastEvent(
      { type: 'menu:updated', vendorId, vendorSlug: vendor.slug, payload: { action: 'updated', item: updated } },
      [`vendor:${vendorId}`, `public:${vendor.slug}`]
    );
    void trackFeatureUsage(vendorId, 'menu_management', 'updated');
    res.json({ item: updated });
  });

  app.delete('/api/vendor/menu/:itemId', requireVendorPermission('menu', 'delete', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    // Block accidental deletion of products referenced as combo components —
    // the vendor must explicitly confirm with ?force=true.
    if (req.query.force !== 'true') {
      const all = await listMenuItems(vendorId);
      const usedBy = all
        .filter(
          (m) =>
            (m.productType || 'single') === 'combo' &&
            (m.comboItems || []).some((c) => c.menuItemId === req.params.itemId)
        )
        .map((m) => m.name);
      if (usedBy.length > 0) {
        res.status(409).json({
          error: `This product is used inside combo(s): ${usedBy.join(', ')}. Deleting it will make those combos unavailable until updated.`,
          combos: usedBy,
        });
        return;
      }
    }
    const ok = await deleteMenuItem(vendorId, req.params.itemId);
    if (!ok) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    const vendor = (await requestVendor(req, vendorId))!;
    broadcastEvent(
      { type: 'menu:updated', vendorId, vendorSlug: vendor.slug, payload: { action: 'deleted', itemId: req.params.itemId } },
      [`vendor:${vendorId}`, `public:${vendor.slug}`]
    );
    void trackFeatureUsage(vendorId, 'menu_management', 'deleted');
    res.json({ deleted: true });
  });

  // --- Tables & QR Codes ---
  app.post('/api/vendor/tables', requireVendorPermission('tables_qr', 'create', 'qr_tables'), planLimitGuard('tables'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const { number, label, capacity, zone } = req.body as {
      number?: string;
      label?: string;
      capacity?: number;
      zone?: string;
    };
    if (!number?.trim()) {
      res.status(400).json({ error: 'Table number is required.' });
      return;
    }
    const existing = await getTableByNumber(vendorId, number);
    if (existing) {
      res.status(409).json({ error: `Table ${number.trim().toUpperCase()} already exists.` });
      return;
    }
    const table: DiningTable = {
      id: `t-${vendorId}-${Date.now().toString(36)}`,
      vendorId,
      number: number.trim().toUpperCase(),
      label: label?.trim() || `Table ${number.trim().toUpperCase()}`,
      capacity: Math.max(1, Number(capacity) || 4),
      zone: zone?.trim() || 'Main Hall',
      status: 'vacant',
      activeOrderIds: [],
    };
    await addTable(table);
    broadcastEvent({ type: 'table:updated', vendorId, payload: table }, [`vendor:${vendorId}`]);
    void trackFeatureUsage(vendorId, 'table_management', 'created');
    res.status(201).json({ table });
  });

  app.delete('/api/vendor/tables/:tableId', requireVendorPermission('tables_qr', 'delete', 'qr_tables'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const ok = await deleteTable(vendorId, req.params.tableId);
    if (!ok) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    broadcastEvent({ type: 'table:updated', vendorId, payload: { deletedId: req.params.tableId } }, [`vendor:${vendorId}`]);
    void trackFeatureUsage(vendorId, 'table_management', 'deleted');
    res.json({ deleted: true });
  });

  // --- Live Orders & KOT Status Progression ---
  app.patch('/api/vendor/orders/:orderId/status', requireVendorPermission('orders', 'update_status', 'live_orders'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const { status } = req.body as { status?: OrderStatus };
    const validStatuses: OrderStatus[] = ['placed', 'preparing', 'ready', 'completed', 'cancelled'];
    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Valid order status is required.' });
      return;
    }

    // Atomic write phase: order status + table occupancy recompute.
    const { updated, updatedTable } = await withTransaction(async () => {
      const updated = await updateOrder(vendorId, req.params.orderId, (o) => ({
        ...o,
        status,
        cancelledBy: status === 'cancelled' ? 'vendor' : o.cancelledBy,
        updatedAt: new Date().toISOString(),
      }));
      if (!updated) return { updated: null, updatedTable: null };

      // Release offer redemption slots consumed by this order.
      if (status === 'cancelled') {
        await voidRedemptionsForOrder(updated.id);
      }

      // If cancelled or completed & paid, check if table can be freed
      let updatedTable: DiningTable | null = null;
      if (updated.tableId && (status === 'cancelled' || (status === 'completed' && updated.paymentStatus === 'paid'))) {
        const vendorOrders = await listOrders(vendorId);
        const stillOpen = vendorOrders.filter(
          (o) =>
            o.tableId === updated.tableId &&
            o.id !== updated.id &&
            o.status !== 'cancelled' &&
            o.paymentStatus !== 'paid'
        );
        updatedTable = await updateTable(vendorId, updated.tableId, (t) => ({
          ...t,
          status: stillOpen.length > 0 ? 'occupied' : 'vacant',
          activeOrderIds: stillOpen.map((o) => o.id),
          // Close the dining session when the table frees; the next visit
          // opens a fresh one instead of inheriting a closed session.
          activeSessionId: stillOpen.length > 0 ? t.activeSessionId : undefined,
        }));
      }
      return { updated, updatedTable };
    });
    if (!updated) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (updatedTable) {
      broadcastEvent({ type: 'table:updated', vendorId, payload: updatedTable }, [`vendor:${vendorId}`]);
    }

    const vendor = (await requestVendor(req, vendorId))!;
    const statusLabel = formatStatusLabel(status);

    // Dispatch conditional WhatsApp / Email notifications for status progression
    const vars = {
      customerName: updated.customerName,
      orderNumber: updated.orderNumber,
      tableNumber: updated.tableNumber || 'Walk-in',
      statusLabel,
      total: `${vendor.settings.currencySymbol}${updated.total.toFixed(2)}`,
      trackerUrl: `/r/${vendor.slug}?order=${updated.id}`,
    };

    if (updated.customerPhone) {
      await dispatchVendorNotification({
        vendor,
        channel: 'whatsapp',
        recipient: updated.customerPhone,
        templateKey: 'status_update',
        variables: vars,
        orderId: updated.id,
      });
    }
    if (updated.customerEmail) {
      await dispatchVendorNotification({
        vendor,
        channel: 'email',
        recipient: updated.customerEmail,
        templateKey: 'status_update',
        variables: vars,
        orderId: updated.id,
        customSubject: `${vendor.settings.restaurantName} — Order ${updated.orderNumber}: ${statusLabel}`,
      });
    }

    broadcastOrderUpdated(vendorId, updated);
    void trackFeatureUsage(vendorId, status === 'preparing' || status === 'ready' ? 'kitchen_display' : 'order_management', `status_${status}`);
    res.json({ order: updated });
  });

  app.delete('/api/vendor/orders/:orderId', requireVendorPermission('orders', 'delete', 'live_orders'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const existing = await getOrderById(vendorId, req.params.orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (existing.status !== 'completed' && existing.status !== 'cancelled') {
      res.status(400).json({ error: 'Only completed or cancelled orders can be deleted.' });
      return;
    }
    await deleteOrder(vendorId, existing.id);
    broadcastEvent(
      { type: 'order:deleted', vendorId, orderId: existing.id, payload: { orderId: existing.id } },
      [`vendor:${vendorId}`]
    );
    void trackFeatureUsage(vendorId, 'order_management', 'deleted');
    res.json({ deleted: true });
  });

  // --- POS Billing & Walk-In / Merged Table Settlement ---
  app.post('/api/vendor/pos/orders', requireVendorPermission('pos', 'create', 'pos_billing'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await requestVendor(req, vendorId))!;
    const body = req.body as {
      orderType?: OrderType;
      tableId?: string;
      deliveryAddress?: string;
      customerName?: string;
      customerPhone?: string;
      customerEmail?: string;
      items?: { menuItemId: string; qty: number; modifierIds?: string[]; notes?: string }[];
      discountAmount?: number;
      settleImmediately?: boolean;
      paymentMode?: PaymentMode;
      splitDetails?: { cash: number; upi: number; card: number };
    };

    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'At least one menu item is required.' });
      return;
    }

    const orderType: OrderType =
      body.orderType === 'takeaway' || body.orderType === 'delivery' || body.orderType === 'dine_in'
        ? body.orderType
        : body.tableId
          ? 'dine_in'
          : 'takeaway';

    if (orderType === 'delivery' && !body.deliveryAddress?.trim()) {
      res.status(400).json({ error: 'Delivery address is required for delivery orders.' });
      return;
    }

    const menu = await listMenuItems(vendorId);
    // Shared resolver: combo-only components are a hard 400 here too — staff
    // cannot ring them up standalone. POS keeps its legacy qty handling.
    const resolved = resolveOrderLines(menu, body.items, { clampQty: false });
    if ('error' in resolved) {
      res.status(400).json({ error: resolved.error });
      return;
    }
    const resolvedItems = resolved.items;

    if (resolvedItems.length === 0) {
      res.status(400).json({ error: 'No valid menu items selected.' });
      return;
    }

    let table: DiningTable | undefined;
    if (orderType === 'dine_in' && body.tableId) {
      table = await getTableById(vendorId, body.tableId);
    }

    const subtotal = Number(resolvedItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
    const discountAmount = Math.max(0, Math.min(subtotal, Number(body.discountAmount) || 0));
    const taxable = Math.max(0, subtotal - discountAmount);
    const taxPercentage = vendor.settings.taxPercentage;
    const taxAmount = Number(((taxable * taxPercentage) / 100).toFixed(2));
    const otConfig = vendor.settings.orderTypes || defaultOrderTypes();
    const deliveryFee =
      orderType === 'delivery'
        ? otConfig.freeDeliveryAbove > 0 && subtotal >= otConfig.freeDeliveryAbove
          ? 0
          : otConfig.deliveryFee
        : 0;
    const total = Number((taxable + taxAmount + deliveryFee).toFixed(2));
    const settle = Boolean(body.settleImmediately);

    // Atomic write phase: order + optional bill + payments + table + customer.
    const { order, createdBill, customer, updatedTable } = await withTransaction(async () => {
      const now = new Date().toISOString();
      const year = new Date().getFullYear();
      const orderNum = formatOrderNumber(year, await nextSequence(vendorId, 'order'));
      const orderId = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      const order: Order = {
        id: orderId,
        vendorId,
        orderNumber: orderNum,
        source: table ? 'pos_table' : 'pos_walkin',
        orderType,
        tableId: table?.id,
        tableNumber:
          orderType === 'dine_in'
            ? table?.number || 'Dine-In'
            : orderType === 'delivery'
              ? 'Delivery'
              : 'Takeaway',
        deliveryAddress: orderType === 'delivery' ? body.deliveryAddress?.trim() : undefined,
        deliveryFee,
        customerName:
          body.customerName?.trim() ||
          (table
            ? `Table ${table.number} Guest`
            : orderType === 'delivery'
              ? 'Delivery Guest'
              : 'Takeaway Guest'),
        customerPhone: body.customerPhone?.trim() || undefined,
        customerEmail: body.customerEmail?.trim() || undefined,
        items: resolvedItems,
        subtotal,
        taxPercentage,
        taxAmount,
        discountAmount,
        total,
        status: settle ? 'completed' : 'preparing',
        paymentStatus: settle ? 'paid' : 'unpaid',
        paymentMode: settle ? body.paymentMode || 'cash' : undefined,
        splitDetails: settle && body.paymentMode === 'split' ? body.splitDetails : undefined,
        createdAt: now,
        updatedAt: now,
      };

      let createdBill: Bill | null = null;
      if (settle) {
        const billNumber = formatBillNumber(year, await nextSequence(vendorId, 'bill'));
        createdBill = {
          id: `bill-${Date.now().toString(36)}`,
          vendorId,
          billNumber,
          orderType: order.orderType,
          tableId: table?.id,
          tableNumber: order.tableNumber,
          deliveryAddress: order.deliveryAddress,
          deliveryFee: order.deliveryFee,
          orderIds: [order.id],
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerEmail: order.customerEmail,
          items: order.items,
          subtotal: order.subtotal,
          discountAmount: order.discountAmount,
          taxPercentage: order.taxPercentage,
          taxAmount: order.taxAmount,
          total: order.total,
          paymentMode: body.paymentMode || 'cash',
          splitDetails: body.paymentMode === 'split' ? body.splitDetails : undefined,
          vendorSnapshot: {
            restaurantName: vendor.settings.restaurantName,
            address: vendor.settings.address,
            gstin: vendor.settings.gstin,
            phone: vendor.settings.phone,
            currencySymbol: vendor.settings.currencySymbol,
          },
          createdAt: now,
        };
        order.billId = createdBill.id;
        await addBill(createdBill);
        await recordBillSettlementPayments({
          vendorId,
          billId: createdBill.id,
          orderId: order.id,
          paymentMode: createdBill.paymentMode,
          splitDetails: createdBill.splitDetails as { cash: number; upi: number; card: number } | undefined,
          total: createdBill.total,
          createdAt: now,
        });
      }

      // POS dine-in orders join the table's current dining session via the
      // same atomic claim as QR orders — concurrent orders share one session.
      let updatedTable: DiningTable | null = null;
      if (table && !settle) {
        const attach = await attachOrderToTableSession(vendorId, table.id, order.id);
        updatedTable = attach.table;
        order.diningSessionId = attach.diningSessionId ?? updatedTable?.activeSessionId;
      }

      await addOrder(order);

      const customer = await upsertCustomerFromOrder(order);
      return { order, createdBill, customer, updatedTable };
    });

    // ---- Post-commit: realtime events ----
    if (updatedTable) {
      broadcastEvent({ type: 'table:updated', vendorId, payload: updatedTable }, [`vendor:${vendorId}`]);
    }
    broadcastEvent({ type: 'crm:updated', vendorId, payload: customer }, [`vendor:${vendorId}`]);
    broadcastEvent({ type: 'order:created', vendorId, payload: order }, [`vendor:${vendorId}`]);
    if (createdBill) {
      broadcastEvent({ type: 'bill:created', vendorId, payload: createdBill }, [`vendor:${vendorId}`]);
    }

    void trackFeatureUsage(vendorId, 'pos_billing', 'order_created');
    res.status(201).json({ order, bill: createdBill });
  });

  app.post('/api/vendor/pos/settle', requireVendorPermission('pos', 'edit', 'pos_billing'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await requestVendor(req, vendorId))!;
    const { orderIds, tableId, discountAmount, paymentMode, splitDetails } = req.body as {
      orderIds?: string[];
      tableId?: string;
      discountAmount?: number;
      paymentMode?: PaymentMode;
      splitDetails?: { cash: number; upi: number; card: number };
    };

    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      res.status(400).json({ error: 'Select at least one order to settle.' });
      return;
    }

    const allOrders = await listOrders(vendorId);
    const targetOrders = allOrders.filter(
      (o) => orderIds.includes(o.id) && o.paymentStatus !== 'paid' && o.status !== 'cancelled'
    );
    if (targetOrders.length === 0) {
      res.status(400).json({ error: 'No unpaid orders found for settlement.' });
      return;
    }

    const mergedItems: OrderItem[] = targetOrders.flatMap((o) => o.items);
    const subtotal = Number(targetOrders.reduce((s, o) => s + o.subtotal, 0).toFixed(2));
    const deliveryFee = Number(targetOrders.reduce((s, o) => s + (o.deliveryFee || 0), 0).toFixed(2));
    const discount = Math.max(0, Math.min(subtotal, Number(discountAmount) || 0));
    const taxable = Math.max(0, subtotal - discount);
    const taxPercentage = vendor.settings.taxPercentage;
    const taxAmount = Number(((taxable * taxPercentage) / 100).toFixed(2));
    const total = Number((taxable + taxAmount + deliveryFee).toFixed(2));
    const primaryOrder = targetOrders[0];

    // Atomic write phase: bill + payments + order updates + table recompute.
    const { bill, updatedOrders, updatedTable } = await withTransaction(async () => {
      const now = new Date().toISOString();
      const year = new Date().getFullYear();
      const billNumber = formatBillNumber(year, await nextSequence(vendorId, 'bill'));

      const bill: Bill = {
        id: `bill-${Date.now().toString(36)}`,
        vendorId,
        billNumber,
        orderType: primaryOrder.orderType,
        tableId: tableId || primaryOrder.tableId,
        tableNumber: primaryOrder.tableNumber,
        deliveryAddress: primaryOrder.deliveryAddress,
        deliveryFee,
        orderIds: targetOrders.map((o) => o.id),
        customerName: primaryOrder.customerName,
        customerPhone: primaryOrder.customerPhone,
        customerEmail: primaryOrder.customerEmail,
        items: mergedItems,
        subtotal,
        discountAmount: discount,
        taxPercentage,
        taxAmount,
        total,
        paymentMode: paymentMode || 'upi',
        splitDetails: paymentMode === 'split' ? splitDetails : undefined,
        vendorSnapshot: {
          restaurantName: vendor.settings.restaurantName,
          address: vendor.settings.address,
          gstin: vendor.settings.gstin,
          phone: vendor.settings.phone,
          currencySymbol: vendor.settings.currencySymbol,
        },
        createdAt: now,
      };

      await addBill(bill);
      await recordBillSettlementPayments({
        vendorId,
        billId: bill.id,
        paymentMode: bill.paymentMode,
        splitDetails: bill.splitDetails as { cash: number; upi: number; card: number } | undefined,
        total: bill.total,
        createdAt: now,
      });

      const updatedOrders: Order[] = [];
      for (const ord of targetOrders) {
        const updatedOrder = await updateOrder(vendorId, ord.id, (o) => ({
          ...o,
          status: 'completed',
          paymentStatus: 'paid',
          paymentMode: bill.paymentMode,
          splitDetails: bill.splitDetails,
          billId: bill.id,
          updatedAt: now,
        }));
        if (updatedOrder) updatedOrders.push(updatedOrder);
      }

      const resolvedTableId = tableId || primaryOrder.tableId;
      let updatedTable: DiningTable | null = null;
      if (resolvedTableId) {
        // listOrders reads committed state (no session) — the orders updated
        // in this transaction still look unpaid there, so exclude them by id.
        const settledIds = new Set(targetOrders.map((o) => o.id));
        const remaining = (await listOrders(vendorId)).filter(
          (o) =>
            o.tableId === resolvedTableId &&
            !settledIds.has(o.id) &&
            o.paymentStatus !== 'paid' &&
            o.status !== 'cancelled'
        );
        updatedTable = await updateTable(vendorId, resolvedTableId, (t) => ({
          ...t,
          status: remaining.length > 0 ? 'occupied' : 'vacant',
          activeOrderIds: remaining.map((o) => o.id),
          activeSessionId: remaining.length > 0 ? t.activeSessionId : undefined,
        }));
      }

      return { bill, updatedOrders, updatedTable };
    });

    // ---- Post-commit: realtime events ----
    for (const updatedOrder of updatedOrders) {
      broadcastOrderUpdated(vendorId, updatedOrder);
    }
    if (updatedTable) {
      broadcastEvent({ type: 'table:updated', vendorId, payload: updatedTable }, [`vendor:${vendorId}`]);
    }

    // Dispatch Digital Invoice notification if contact exists and channel enabled
    const vars = {
      customerName: bill.customerName,
      billNumber: bill.billNumber,
      orderNumber: targetOrders.map((o) => o.orderNumber).join(', '),
      total: `${vendor.settings.currencySymbol}${bill.total.toFixed(2)}`,
      paymentMode: bill.paymentMode.toUpperCase(),
    };
    if (bill.customerPhone) {
      await dispatchVendorNotification({
        vendor,
        channel: 'whatsapp',
        recipient: bill.customerPhone,
        templateKey: 'digital_invoice',
        variables: vars,
        customMessage: `Thank you for dining at ${vendor.settings.restaurantName}, ${bill.customerName}! Digital Receipt ${bill.billNumber} · Total Paid: ${vars.total} (${vars.paymentMode}).`,
      });
    }
    if (bill.customerEmail) {
      await dispatchVendorNotification({
        vendor,
        channel: 'email',
        recipient: bill.customerEmail,
        templateKey: 'digital_invoice',
        variables: vars,
      });
    }

    broadcastEvent({ type: 'bill:created', vendorId, payload: bill }, [`vendor:${vendorId}`]);
    void trackFeatureUsage(vendorId, 'pos_billing', 'bill_settled');
    res.status(201).json({ bill });
  });

  // Void settled receipts: removes the bill and returns linked orders to unpaid
  app.delete('/api/vendor/pos/bills', requireVendorPermission('pos', 'delete', 'pos_billing'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const { billIds } = req.body as { billIds?: string[] };
    if (!Array.isArray(billIds) || billIds.length === 0) {
      res.status(400).json({ error: 'Select at least one bill to delete.' });
      return;
    }

    const existing = await listBills(vendorId, 1000);
    const targets = existing.filter((b) => billIds.includes(b.id));
    if (targets.length === 0) {
      res.status(404).json({ error: 'No matching bills found.' });
      return;
    }

    // Atomic write phase: bill deletes + payment deletes + order reverts + table recompute.
    const { deletedBillIds, revertedOrders, updatedTables } = await withTransaction(async () => {
      const now = new Date().toISOString();
      const affectedTableIds = new Set<string>();
      const revertedOrders: Order[] = [];
      const deletedBillIds: string[] = [];
      const updatedTables: DiningTable[] = [];

      for (const bill of targets) {
        const removed = await deleteBill(vendorId, bill.id);
        if (!removed) continue;
        deletedBillIds.push(bill.id);
        await PaymentModel.deleteMany({ vendorId, billId: bill.id }, { session: ambientSession() });

        for (const orderId of bill.orderIds) {
          const order = await getOrderById(vendorId, orderId);
          if (!order || order.billId !== bill.id) continue;
          const updated = await updateOrder(vendorId, order.id, (o) => ({
            ...o,
            status: o.status === 'completed' ? 'ready' : o.status,
            paymentStatus: 'unpaid',
            paymentMode: undefined,
            paymentGateway: undefined,
            paymentTransactionId: undefined,
            paymentLast4: undefined,
            paymentVerifiedAt: undefined,
            splitDetails: undefined,
            billId: undefined,
            updatedAt: now,
          }));
          if (updated) {
            revertedOrders.push(updated);
            if (updated.tableId) affectedTableIds.add(updated.tableId);
          }
        }
        if (bill.tableId) affectedTableIds.add(bill.tableId);
      }

      // Recompute occupancy for tables whose orders were reverted to unpaid.
      // listOrders reads committed state — orders reverted in this tx still
      // look paid there, so substitute their post-revert status explicitly.
      const allOrders = await listOrders(vendorId);
      const revertedById = new Map(revertedOrders.map((o) => [o.id, o]));
      for (const tableId of affectedTableIds) {
        const remaining = allOrders.filter((o) => {
          if (o.tableId !== tableId || o.status === 'cancelled') return false;
          const eff = revertedById.get(o.id) ?? o;
          return eff.paymentStatus !== 'paid';
        });
        const updatedTable = await updateTable(vendorId, tableId, (t) => ({
          ...t,
          status: remaining.length > 0 ? 'occupied' : 'vacant',
          activeOrderIds: remaining.map((o) => o.id),
          activeSessionId: remaining.length > 0 ? t.activeSessionId : undefined,
        }));
        if (updatedTable) updatedTables.push(updatedTable);
      }

      return { deletedBillIds, revertedOrders, updatedTables };
    });

    // ---- Post-commit: realtime events ----
    for (const updated of revertedOrders) {
      broadcastOrderUpdated(vendorId, updated);
    }
    for (const updatedTable of updatedTables) {
      broadcastEvent({ type: 'table:updated', vendorId, payload: updatedTable }, [`vendor:${vendorId}`]);
    }

    broadcastEvent(
      { type: 'bill:deleted', vendorId, payload: { billIds: deletedBillIds } },
      [`vendor:${vendorId}`]
    );
    void trackFeatureUsage(vendorId, 'pos_billing', 'bill_deleted');
    res.json({ deleted: deletedBillIds.length, revertedOrders: revertedOrders.length });
  });

  // --- CRM & Campaigns ---
  app.get('/api/vendor/customers', requireVendorPermission('crm', 'view', 'crm'), async (req: AuthedRequest, res) => {
    const customers = await listCustomers(req.authUser!.vendorId!);
    void trackFeatureUsage(req.authUser!.vendorId, 'customer_management', 'viewed');
    void trackFeatureUsage(req.authUser!.vendorId, 'customer_profiles', 'viewed');
    res.json({ customers });
  });

  app.delete('/api/vendor/customers/:customerId', requireVendorPermission('crm', 'delete', 'crm'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const ok = await deleteCustomer(vendorId, req.params.customerId);
    if (!ok) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    broadcastEvent(
      { type: 'crm:deleted', vendorId, payload: { customerId: req.params.customerId } },
      [`vendor:${vendorId}`]
    );
    void trackFeatureUsage(vendorId, 'customer_management', 'deleted');
    res.json({ deleted: true });
  });

  app.post('/api/vendor/campaigns', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await requestVendor(req, vendorId))!;
    const eff = await resolveEffectiveEntitlements(vendor);
    // Allow trigger from either Campaigns module or CRM 1-click promo
    if (!eff.sidebarModules.campaigns && !eff.sidebarModules.crm) {
      res.status(403).json({ error: 'Campaigns and CRM modules are disabled for this vendor.' });
      return;
    }
    if (!(await staffHasPermission(req.authUser!, 'offers', 'create'))) {
      res.status(403).json({ error: 'You do not have "create" permission for Offers & Campaigns.', code: 'PERMISSION_DENIED' });
      return;
    }

    const { title, channel, targetTag, subject, message, customerIds } = req.body as {
      title?: string;
      channel?: 'whatsapp' | 'email';
      targetTag?: 'all' | 'VIP' | 'Repeat' | 'New';
      subject?: string;
      message?: string;
      customerIds?: string[];
    };

    if (!title?.trim() || !message?.trim() || (channel !== 'whatsapp' && channel !== 'email')) {
      res.status(400).json({ error: 'Campaign title, channel, and message are required.' });
      return;
    }

    const adminAllowed =
      channel === 'whatsapp' ? eff.alertChannels.whatsapp : eff.alertChannels.email;
    if (!adminAllowed) {
      res.status(403).json({
        error: `${channel === 'whatsapp' ? 'WhatsApp' : 'Email'} channel is disabled by Super Admin. Contact Admin to activate.`,
      });
      return;
    }

    const allCustomers = await listCustomers(vendorId);
    const recipients = allCustomers.filter((c) => {
      if (Array.isArray(customerIds) && customerIds.length > 0) {
        return customerIds.includes(c.id);
      }
      if (!targetTag || targetTag === 'all') return true;
      return c.tags.includes(targetTag);
    });

    const campaignId = `camp-${Date.now().toString(36)}`;
    let sentCount = 0;
    let skippedCount = 0;

    for (const c of recipients) {
      const contact = channel === 'whatsapp' ? c.phone : c.email;
      if (!contact) {
        skippedCount += 1;
        continue;
      }
      const log = await dispatchVendorNotification({
        vendor,
        channel,
        recipient: contact,
        templateKey: 'promo_campaign',
        campaignId,
        customMessage: message,
        customSubject: subject,
        variables: {
          customerName: c.name,
          restaurantName: vendor.settings.restaurantName,
        },
      });
      if (log?.status === 'sent') sentCount += 1;
      else skippedCount += 1;
    }

    const campaign: Campaign = {
      id: campaignId,
      vendorId,
      title: title.trim(),
      channel,
      targetTag: targetTag || 'all',
      subject: subject?.trim(),
      message: message.trim(),
      sentCount,
      skippedCount,
      createdAt: new Date().toISOString(),
    };

    await addCampaign(campaign);
    broadcastEvent({ type: 'campaign:created', vendorId, payload: campaign }, [`vendor:${vendorId}`]);
    void trackFeatureUsage(vendorId, 'discount_campaigns', 'created');
    void trackFeatureUsage(vendorId, 'customer_engagement', 'campaign_created');
    res.status(201).json({ campaign });
  });

  app.put('/api/vendor/templates/:templateId', requireVendorPermission('offers', 'edit', 'campaigns'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const { subject, body } = req.body as { subject?: string; body?: string };
    const updated = await updateNotificationTemplate(vendorId, req.params.templateId, { subject, body });
    if (!updated) {
      res.status(404).json({ error: 'Template not found' });
      return;
    }
    void trackFeatureUsage(req.authUser!.vendorId, 'customer_engagement', 'template_updated');
    res.json({ template: updated });
  });

  // =========================================================================
  // REVIEWS & FEEDBACK MANAGEMENT (Vendor Dashboard)
  // =========================================================================
  app.get('/api/vendor/reviews', requireVendorPermission('reviews', 'view', 'reviews'), async (req: AuthedRequest, res) => {
    const reviews = await listReviews(req.authUser!.vendorId!);
    res.json({ reviews });
  });

  app.patch('/api/vendor/reviews/:reviewId', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const review = await getReviewById(req.params.reviewId);
    if (!review || review.vendorId !== vendorId) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }
    const vendor = (await requestVendor(req, vendorId))!;
    if (!vendor.entitlements.sidebarModules.reviews) {
      res.status(403).json({ error: 'Reviews module is disabled for this vendor.', code: 'MODULE_DISABLED' });
      return;
    }

    const body = req.body as { status?: ReviewStatus; vendorReply?: string; clearReply?: boolean };
    const nextStatus = body.status;
    const hasStatus = nextStatus !== undefined;
    const hasReply = body.vendorReply !== undefined || body.clearReply === true;

    if (!hasStatus && !hasReply) {
      res.status(400).json({ error: 'Nothing to update.' });
      return;
    }
    if (hasStatus && !['pending', 'published', 'hidden'].includes(nextStatus!)) {
      res.status(400).json({ error: 'Invalid review status.' });
      return;
    }

    // Staff users need the specific action permission(s); owner bypasses.
    if (hasStatus) {
      const action = nextStatus === 'published' ? 'approve' : 'hide';
      if (!(await staffHasPermission(req.authUser!, 'reviews', action))) {
        res.status(403).json({ error: 'Missing reviews moderation permission.', code: 'PERMISSION_DENIED' });
        return;
      }
    }
    if (hasReply && !(await staffHasPermission(req.authUser!, 'reviews', 'reply'))) {
      res.status(403).json({ error: 'Missing reviews reply permission.', code: 'PERMISSION_DENIED' });
      return;
    }

    const now = new Date().toISOString();
    const updated = await updateReview(review.id, (r) => ({
      ...r,
      status: hasStatus ? nextStatus! : r.status,
      vendorReply:
        body.clearReply === true
          ? undefined
          : body.vendorReply !== undefined
            ? sanitizeReviewMessage(body.vendorReply)
            : r.vendorReply,
      repliedAt:
        body.vendorReply !== undefined && body.vendorReply.trim()
          ? now
          : body.clearReply === true
            ? undefined
            : r.repliedAt,
      updatedAt: now,
    }));
    if (!updated) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }
    await broadcastReviewChange(updated);
    void trackFeatureUsage(req.authUser!.vendorId, 'customer_reviews', 'replied');
    res.json({ review: updated });
  });

  app.delete('/api/vendor/reviews/:reviewId', requireVendorPermission('reviews', 'delete', 'reviews'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const review = await getReviewById(req.params.reviewId);
    if (!review || review.vendorId !== vendorId) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }
    await deleteReview(review.id);
    await broadcastReviewChange(review);
    void trackFeatureUsage(req.authUser!.vendorId, 'customer_reviews', 'deleted');
    res.json({ deleted: true });
  });

  // =========================================================================
  // VENDOR USERS & CUSTOM ROLES (RBAC)
  // =========================================================================
  app.get('/api/vendor/users', requireVendorPermission('users', 'view', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const [users, roles] = await Promise.all([listVendorUsers(vendorId), listVendorRoles(vendorId)]);
    res.json({
      users: users.map(sanitizeVendorUser),
      roles,
      currentUserId: req.authUser!.vendorUserId || null,
      isOwner: !req.authUser!.vendorUserId,
    });
  });

  app.get('/api/vendor/roles', requireVendorPermission('users', 'view', 'users'), async (req: AuthedRequest, res) => {
    const roles = await listVendorRoles(req.authUser!.vendorId!);
    res.json({ roles });
  });

  const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,40}$/;

  app.post('/api/vendor/users', requireVendorPermission('users', 'create', 'users'), planLimitGuard('staff_users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as {
      name?: string;
      username?: string;
      email?: string;
      password?: string;
      roleId?: string;
      active?: boolean;
    };

    const name = body.name?.trim() || '';
    const username = (body.username || '').trim().toLowerCase();
    const email = body.email?.trim().toLowerCase() || '';
    const password = body.password || '';
    const roleId = body.roleId?.trim() || '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
      return;
    }
    if (!USERNAME_RE.test(username)) {
      res.status(400).json({ error: 'Username must be 3-40 chars (letters, numbers, . _ -).' });
      return;
    }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const role = await getVendorRoleById(roleId);
    if (!role || role.vendorId !== vendorId) {
      res.status(400).json({ error: 'Please assign a valid role.' });
      return;
    }

    // Staff actors cannot grant permissions beyond their own role.
    if (req.authUser!.vendorUserId) {
      const actorPerms = await actorPermissions(req.authUser!);
      if (actorPerms !== 'owner' && !permissionsWithinScope(role.permissions, actorPerms)) {
        res.status(403).json({ error: 'You cannot assign a role with permissions beyond your own.', code: 'PERMISSION_DENIED' });
        return;
      }
    }

    if (await findVendorUserByCredential(username) || (email && (await findVendorUserByCredential(email)))) {
      res.status(409).json({ error: 'Username or email is already in use by another staff account.' });
      return;
    }
    // Avoid colliding with the vendor owner login credentials
    const ownerHit =
      (await findVendorByCredential(username)) || (email ? await findVendorByCredential(email) : undefined);
    if (ownerHit) {
      res.status(409).json({ error: 'Username or email conflicts with the restaurant owner login.' });
      return;
    }

    const now = new Date().toISOString();
    const user: VendorUser = {
      id: `vu-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      vendorId,
      name,
      username,
      email: email || undefined,
      passwordHash: hashPassword(password),
      roleId,
      active: body.active !== false,
      createdAt: now,
      updatedAt: now,
    };
    await addVendorUser(user);
    void trackFeatureUsage(vendorId, 'staff_management', 'created');
    res.status(201).json({ user: sanitizeVendorUser(user) });
  });

  app.patch('/api/vendor/users/:userId', requireVendorPermission('users', 'edit', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const target = await getVendorUserById(req.params.userId);
    if (!target || target.vendorId !== vendorId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (req.authUser!.vendorUserId === target.id) {
      res.status(400).json({ error: 'You cannot edit your own account here.' });
      return;
    }

    const body = req.body as {
      name?: string;
      username?: string;
      email?: string;
      password?: string;
      roleId?: string;
      active?: boolean;
    };

    let nextRole: VendorRole | undefined;
    if (body.roleId !== undefined) {
      nextRole = await getVendorRoleById(body.roleId);
      if (!nextRole || nextRole.vendorId !== vendorId) {
        res.status(400).json({ error: 'Please assign a valid role.' });
        return;
      }
      if (req.authUser!.vendorUserId) {
        const actorPerms = await actorPermissions(req.authUser!);
        if (actorPerms !== 'owner' && !permissionsWithinScope(nextRole.permissions, actorPerms)) {
          res.status(403).json({ error: 'You cannot assign a role with permissions beyond your own.', code: 'PERMISSION_DENIED' });
          return;
        }
      }
    }

    const nextUsername = body.username !== undefined ? body.username.trim().toLowerCase() : target.username;
    if (body.username !== undefined && !USERNAME_RE.test(nextUsername)) {
      res.status(400).json({ error: 'Username must be 3-40 chars (letters, numbers, . _ -).' });
      return;
    }
    const nextEmail =
      body.email !== undefined ? (body.email.trim().toLowerCase() || undefined) : target.email;
    if (nextEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nextEmail)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    if (body.password !== undefined && (body.password.length < 6 || body.password.length > 128)) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    if (
      nextUsername !== target.username.toLowerCase() ||
      (nextEmail || '') !== (target.email || '').toLowerCase()
    ) {
      const conflict =
        (await findVendorUserByCredential(nextUsername)) ||
        (nextEmail ? await findVendorUserByCredential(nextEmail) : undefined);
      if (conflict && conflict.id !== target.id) {
        res.status(409).json({ error: 'Username or email is already in use.' });
        return;
      }
      const ownerHit =
        (await findVendorByCredential(nextUsername)) ||
        (nextEmail ? await findVendorByCredential(nextEmail) : undefined);
      if (ownerHit) {
        res.status(409).json({ error: 'Username or email conflicts with the restaurant owner login.' });
        return;
      }
    }

    // Prevent deactivating the last active staff user
    if (body.active === false && target.active) {
      const all = await listVendorUsers(vendorId);
      const otherActive = all.filter((u) => u.id !== target.id && u.active);
      if (otherActive.length === 0) {
        res.status(400).json({ error: 'Cannot deactivate the last active staff user.' });
        return;
      }
    }

    const updated = await updateVendorUser(target.id, (u) => ({
      ...u,
      name: body.name?.trim() || u.name,
      username: nextUsername,
      email: nextEmail,
      passwordHash: body.password ? hashPassword(body.password) : u.passwordHash,
      roleId: nextRole ? nextRole.id : u.roleId,
      active: body.active !== undefined ? Boolean(body.active) : u.active,
      updatedAt: new Date().toISOString(),
    }));
    void trackFeatureUsage(vendorId, 'staff_management', 'updated');
    res.json({ user: updated ? sanitizeVendorUser(updated) : null });
  });

  app.delete('/api/vendor/users/:userId', requireVendorPermission('users', 'delete', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const target = await getVendorUserById(req.params.userId);
    if (!target || target.vendorId !== vendorId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (req.authUser!.vendorUserId === target.id) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }
    await deleteVendorUser(target.id);
    void trackFeatureUsage(req.authUser!.vendorId, 'staff_management', 'deleted');
    res.json({ deleted: true });
  });

  app.post('/api/vendor/roles', requireVendorPermission('users', 'create', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as { name?: string; permissions?: unknown };
    const name = body.name?.trim() || '';
    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Role name must be between 2 and 60 characters.' });
      return;
    }
    const permissions = sanitizePermissions(body.permissions);
    if (req.authUser!.vendorUserId) {
      const actorPerms = await actorPermissions(req.authUser!);
      if (actorPerms !== 'owner' && !permissionsWithinScope(permissions, actorPerms)) {
        res.status(403).json({ error: 'You cannot create a role with permissions beyond your own.', code: 'PERMISSION_DENIED' });
        return;
      }
    }
    const existing = await listVendorRoles(vendorId);
    if (existing.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: 'A role with this name already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const role: VendorRole = {
      id: `role-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      vendorId,
      name,
      permissions,
      createdAt: now,
      updatedAt: now,
    };
    await addVendorRole(role);
    void trackFeatureUsage(vendorId, 'role_permissions', 'created');
    res.status(201).json({ role });
  });

  app.patch('/api/vendor/roles/:roleId', requireVendorPermission('users', 'edit', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const target = await getVendorRoleById(req.params.roleId);
    if (!target || target.vendorId !== vendorId) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    const body = req.body as { name?: string; permissions?: unknown };
    const nextName = body.name?.trim() || target.name;
    if (nextName.length < 2 || nextName.length > 60) {
      res.status(400).json({ error: 'Role name must be between 2 and 60 characters.' });
      return;
    }
    const nextPermissions =
      body.permissions !== undefined ? sanitizePermissions(body.permissions) : target.permissions;

    // Non-owner staff cannot expand a role beyond their own permissions,
    // and cannot edit roles that already exceed their scope.
    if (req.authUser!.vendorUserId) {
      const actorPerms = await actorPermissions(req.authUser!);
      if (actorPerms !== 'owner') {
        if (!permissionsWithinScope(nextPermissions, actorPerms)) {
          res.status(403).json({ error: 'You cannot grant permissions beyond your own.', code: 'PERMISSION_DENIED' });
          return;
        }
        if (!permissionsWithinScope(target.permissions, actorPerms)) {
          res.status(403).json({ error: 'You cannot edit a role that exceeds your own permissions.', code: 'PERMISSION_DENIED' });
          return;
        }
      }
    }

    const siblings = await listVendorRoles(vendorId);
    if (siblings.some((r) => r.id !== target.id && r.name.toLowerCase() === nextName.toLowerCase())) {
      res.status(409).json({ error: 'A role with this name already exists.' });
      return;
    }

    const updated = await updateVendorRole(target.id, (r) => ({
      ...r,
      name: nextName,
      permissions: nextPermissions,
      updatedAt: new Date().toISOString(),
    }));
    void trackFeatureUsage(vendorId, 'role_permissions', 'updated');
    res.json({ role: updated });
  });

  app.delete('/api/vendor/roles/:roleId', requireVendorPermission('users', 'delete', 'users'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const target = await getVendorRoleById(req.params.roleId);
    if (!target || target.vendorId !== vendorId) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    if (req.authUser!.vendorUserId) {
      const actorPerms = await actorPermissions(req.authUser!);
      if (actorPerms !== 'owner' && !permissionsWithinScope(target.permissions, actorPerms)) {
        res.status(403).json({ error: 'You cannot delete a role that exceeds your own permissions.', code: 'PERMISSION_DENIED' });
        return;
      }
    }
    const users = await listVendorUsers(vendorId);
    if (users.some((u) => u.roleId === target.id)) {
      res.status(409).json({ error: 'This role is still assigned to one or more users. Reassign them first.' });
      return;
    }
    await deleteVendorRole(target.id);
    void trackFeatureUsage(req.authUser!.vendorId, 'role_permissions', 'deleted');
    res.json({ deleted: true });
  });

  // =========================================================================
  // REALTIME FALLBACK (WebSocket replacement for serverless deployments)
  // =========================================================================
  // =========================================================================
  // SAAS: SUBSCRIPTION PLANS / FEATURES / PRICING / ENQUIRIES / SUBSCRIPTIONS
  // =========================================================================
  app.get('/api/admin/saas/overview', requireSuperAdmin, async (_req, res) => {
    res.json({ overview: await getSaasOverview() });
  });

  // ---- SaaS settings (pricing visibility + landing content) ----
  app.get('/api/admin/saas/settings', requireSuperAdmin, async (_req, res) => {
    res.json({ saas: await getSaasSettings() });
  });

  app.put('/api/admin/saas/settings', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<SaasSettings>;
    const current = await getSaasSettings();
    const merged: SaasSettings = {
      pricing: { ...current.pricing, ...(body.pricing || {}) },
      landing: {
        ...current.landing,
        ...(body.landing || {}),
        demoCtaPlacements: {
          ...current.landing.demoCtaPlacements,
          ...(body.landing?.demoCtaPlacements || {}),
        },
      },
      demoAccessDays:
        body.demoAccessDays !== undefined
          ? Math.max(1, Math.min(365, Math.floor(Number(body.demoAccessDays) || current.demoAccessDays)))
          : current.demoAccessDays,
      demoReminders: {
        ...current.demoReminders,
        ...(body.demoReminders || {}),
      },
      renewalReminders: {
        ...current.renewalReminders,
        ...(body.renewalReminders || {}),
        channels: {
          ...current.renewalReminders.channels,
          ...(body.renewalReminders?.channels || {}),
        },
      },
      upgradeSuggestions: {
        ...current.upgradeSuggestions,
        ...(body.upgradeSuggestions || {}),
      },
      defaultPlanId:
        body.defaultPlanId !== undefined
          ? body.defaultPlanId || undefined
          : current.defaultPlanId,
    };
    const platformSettings = await updateSaasSettings(merged);
    broadcastEvent({ type: 'platform:updated', payload: platformSettings }, ['admin', 'public:platform']);
    res.json({ saas: merged });
  });

  // ---- Subscription plans ----
  app.get('/api/admin/saas/plans', requireSuperAdmin, async (req, res) => {
    const includeArchived = req.query.includeArchived === '1' || req.query.includeArchived === 'true';
    const plans = await listSubscriptionPlans({ includeArchived });
    res.json({ plans });
  });

  app.post('/api/admin/saas/plans', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<SubscriptionPlan>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Plan name is required.' });
      return;
    }
    try {
      const plan = await createSubscriptionPlan(body);
      res.status(201).json({ plan });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        res.status(409).json({ error: 'A plan with this code already exists.' });
        return;
      }
      throw err;
    }
  });

  app.get('/api/admin/saas/plans/:planId', requireSuperAdmin, async (req, res) => {
    const plan = await getSubscriptionPlan(req.params.planId);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    res.json({ plan });
  });

  app.patch('/api/admin/saas/plans/:planId', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<SubscriptionPlan>;
    if (body.name !== undefined && !body.name.trim()) {
      res.status(400).json({ error: 'Plan name cannot be empty.' });
      return;
    }
    try {
      const plan = await updateSubscriptionPlan(req.params.planId, body);
      if (!plan) {
        res.status(404).json({ error: 'Plan not found' });
        return;
      }
      res.json({ plan });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        res.status(409).json({ error: 'A plan with this code already exists.' });
        return;
      }
      throw err;
    }
  });

  app.delete('/api/admin/saas/plans/:planId', requireSuperAdmin, async (req, res) => {
    const result = await archiveSubscriptionPlan(req.params.planId);
    if (!result) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    res.json({ result });
  });

  app.post('/api/admin/saas/plans/:planId/duplicate', requireSuperAdmin, async (req, res) => {
    const plan = await duplicateSubscriptionPlan(req.params.planId);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    res.status(201).json({ plan });
  });

  app.put('/api/admin/saas/plans/order', requireSuperAdmin, async (req, res) => {
    const ids = (req.body as { ids?: unknown }).ids;
    if (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string')) {
      res.status(400).json({ error: 'ids must be an array of plan ids.' });
      return;
    }
    await reorderSubscriptionPlans(ids as string[]);
    res.json({ ok: true });
  });

  // ---- Feature definitions ----
  app.get('/api/admin/saas/features', requireSuperAdmin, async (_req, res) => {
    res.json({ features: await listFeatureDefinitions() });
  });

  app.post('/api/admin/saas/features', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<FeatureDefinition>;
    if (!body.name?.trim() || !body.key?.trim()) {
      res.status(400).json({ error: 'Feature name and key are required.' });
      return;
    }
    const validCategories = ['customer_experience', 'restaurant_management', 'business_management', 'marketing'];
    if (body.category && !validCategories.includes(body.category)) {
      res.status(400).json({ error: 'Invalid feature category.' });
      return;
    }
    try {
      const feature = await createFeatureDefinition(body);
      res.status(201).json({ feature });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        res.status(409).json({ error: 'A feature with this key already exists.' });
        return;
      }
      throw err;
    }
  });

  app.patch('/api/admin/saas/features/:featureId', requireSuperAdmin, async (req, res) => {
    const body = req.body as Partial<FeatureDefinition>;
    const feature = await updateFeatureDefinition(req.params.featureId, body);
    if (!feature) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }
    res.json({ feature });
  });

  app.delete('/api/admin/saas/features/:featureId', requireSuperAdmin, async (req, res) => {
    const deleted = await deleteFeatureDefinition(req.params.featureId);
    if (!deleted) {
      res.status(409).json({ error: 'Feature is assigned to one or more plans. Deactivate it instead.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---- Vendor subscriptions ----
  app.get('/api/admin/saas/subscriptions', requireSuperAdmin, async (_req, res) => {
    res.json({ subscriptions: await listVendorSubscriptions() });
  });

  app.get('/api/admin/saas/vendors/:vendorId/subscription', requireSuperAdmin, async (req, res) => {
    const vendor = await getVendorById(req.params.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const [subscription, entitlements, usage, history] = await Promise.all([
      getVendorSubscription(vendor.id),
      resolveEffectiveEntitlements(vendor),
      getVendorUsageSummary(vendor.id),
      listSubscriptionHistory(vendor.id, 50),
    ]);
    res.json({ subscription, entitlements, usage, history });
  });

  app.post('/api/admin/saas/vendors/:vendorId/subscription', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const vendor = await getVendorById(req.params.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const body = req.body as {
      planId?: string;
      billingInterval?: BillingInterval;
      status?: SubscriptionStatus;
      isTrial?: boolean;
      paymentStatus?: 'unpaid' | 'paid' | 'trial' | 'manual';
      periodDays?: number;
      currentPeriodEnd?: string;
      adminNotes?: string;
      limitOverrides?: Record<string, number | 'unlimited'>;
      couponCode?: string;
    };
    if (body.planId && !(await getSubscriptionPlan(body.planId))) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }

    // Optional SaaS coupon — validated before assignment so an invalid code
    // never creates a subscription or consumes usage.
    let couponCheck;
    const couponCode = body.couponCode ? normalizeCouponCode(body.couponCode) : undefined;
    if (couponCode) {
      if (!body.planId) {
        res.status(400).json({ error: 'A coupon requires a plan (the discount applies to the plan price).' });
        return;
      }
      const plan = await getSubscriptionPlan(body.planId);
      const interval = body.billingInterval || 'monthly';
      const price = plan?.prices?.[interval as keyof NonNullable<typeof plan>['prices']];
      couponCheck = await validateCoupon({
        code: couponCode,
        vendorId: vendor.id,
        planId: body.planId,
        billingInterval: interval,
        amountPaise: Math.round((price || 0) * 100),
      });
      if (!couponCheck.valid) {
        res.status(400).json({ error: `Coupon rejected: ${couponCheck.reason}` });
        return;
      }
    }

    const subscription = await assignSubscription(vendor.id, {
      planId: body.planId,
      billingInterval: body.billingInterval,
      status: body.status,
      isTrial: body.isTrial,
      paymentStatus: body.paymentStatus,
      periodDays: body.periodDays,
      currentPeriodEnd: body.currentPeriodEnd,
      adminNotes: body.adminNotes,
      limitOverrides: body.limitOverrides,
    }, req.authUser?.userId);

    // Redeem after the subscription exists — usage is only consumed on success.
    let coupon: { discountAmountPaise: number; finalAmountPaise: number } | undefined;
    let couponError: string | undefined;
    if (couponCode && couponCheck?.valid) {
      const r = await redeemCoupon({
        code: couponCode,
        vendorId: vendor.id,
        subscriptionId: subscription.id,
        originalAmountPaise: couponCheck.originalAmountPaise || 0,
      });
      if (r.error) couponError = r.error;
      else coupon = { discountAmountPaise: r.discountAmountPaise || 0, finalAmountPaise: r.finalAmountPaise || 0 };
    }

    invalidateEntitlementsCache(vendor.id);
    broadcastEvent({ type: 'vendor:updated', vendorId: vendor.id, vendorSlug: vendor.slug, payload: vendor }, ['admin', `vendor:${vendor.id}`]);
    res.status(201).json({ subscription, coupon, couponError });
  });

  app.patch('/api/admin/saas/subscriptions/:subscriptionId', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = req.body as Partial<{
      planId: string;
      billingInterval: BillingInterval;
      status: SubscriptionStatus;
      paymentStatus: 'unpaid' | 'paid' | 'trial' | 'manual';
      currentPeriodEnd: string;
      trialEndsAt: string;
      adminNotes: string;
      limitOverrides: Record<string, number | 'unlimited'>;
    }>;
    if (body.status && !['trial', 'active', 'expired', 'suspended', 'cancelled'].includes(body.status)) {
      res.status(400).json({ error: 'Invalid subscription status.' });
      return;
    }
    if (body.planId) {
      const plan = await getSubscriptionPlan(body.planId);
      if (!plan) {
        res.status(400).json({ error: 'Plan not found.' });
        return;
      }
      body.planId = plan.id;
    }
    const existing = await listVendorSubscriptions();
    const target = existing.find((s) => s.id === req.params.subscriptionId);
    if (!target) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const subscription = await updateSubscription(req.params.subscriptionId, body, req.authUser?.userId);
    invalidateEntitlementsCache(target.vendorId);
    res.json({ subscription });
  });

  app.post('/api/admin/saas/subscriptions/:subscriptionId/extend', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const days = Math.floor(Number((req.body as { days?: number }).days));
    if (!Number.isFinite(days) || days <= 0 || days > 3650) {
      res.status(400).json({ error: 'days must be a positive integer (max 3650).' });
      return;
    }
    const existing = await listVendorSubscriptions();
    const target = existing.find((s) => s.id === req.params.subscriptionId);
    if (!target) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const subscription = await extendSubscription(req.params.subscriptionId, days, req.authUser?.userId);
    invalidateEntitlementsCache(target.vendorId);
    res.json({ subscription });
  });

  app.get('/api/admin/saas/subscription-history', requireSuperAdmin, async (req, res) => {
    const vendorId = typeof req.query.vendorId === 'string' ? req.query.vendorId : undefined;
    res.json({ history: await listSubscriptionHistory(vendorId, 200) });
  });

  // Admin correction of a history entry's notes (audit fields stay immutable).
  app.patch('/api/admin/saas/subscription-history/:id', requireSuperAdmin, async (req, res) => {
    const notes = typeof (req.body as { notes?: unknown }).notes === 'string'
      ? ((req.body as { notes: string }).notes || '').slice(0, 2000)
      : undefined;
    if (notes === undefined) {
      res.status(400).json({ error: 'notes (string) is required.' });
      return;
    }
    const entry = await updateSubscriptionHistoryNotes(req.params.id, notes);
    if (!entry) {
      res.status(404).json({ error: 'History entry not found.' });
      return;
    }
    res.json({ entry });
  });

  app.delete('/api/admin/saas/subscription-history/:id', requireSuperAdmin, async (req, res) => {
    const ok = await deleteSubscriptionHistoryEntry(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'History entry not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Cancel a subscription record. Soft-cancel only — the document and its
  // history/payments references are preserved for audit.
  app.delete('/api/admin/saas/subscriptions/:subscriptionId', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const existing = await listVendorSubscriptions();
    const target = existing.find((s) => s.id === req.params.subscriptionId);
    if (!target) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    if (target.status === 'cancelled') {
      res.json({ subscription: target });
      return;
    }
    const subscription = await updateSubscription(req.params.subscriptionId, {
      status: 'cancelled',
      adminNotes: `Cancelled via admin SaaS billing (${req.authUser?.userId || 'admin'})`,
    }, req.authUser?.userId);
    invalidateEntitlementsCache(target.vendorId);
    res.json({ subscription });
  });

  // =========================================================================
  // DEMO ACCOUNTS & SAAS NOTIFICATIONS (Module 9.2)
  // =========================================================================
  app.get('/api/admin/saas/demos', requireSuperAdmin, async (_req, res) => {
    res.json({ demos: await listDemoSubscriptions() });
  });

  // Convert an expired/live demo subscription to a paid plan directly
  // (complements the enquiry-keyed convert flow for demos without an enquiry).
  app.post('/api/admin/saas/demos/:subscriptionId/convert', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const sub = (await listVendorSubscriptions()).find((s) => s.id === req.params.subscriptionId);
    if (!sub || !sub.isDemo) {
      res.status(404).json({ error: 'Demo subscription not found.' });
      return;
    }
    const body = req.body as { planId?: string; billingInterval?: BillingInterval; paymentStatus?: 'unpaid' | 'paid' | 'manual' };
    if (!body.planId) {
      res.status(400).json({ error: 'planId is required to convert a demo to a paid plan.' });
      return;
    }
    const plan = await getSubscriptionPlan(body.planId);
    if (!plan) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }
    if (body.billingInterval && !['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time'].includes(body.billingInterval)) {
      res.status(400).json({ error: 'Invalid billing interval.' });
      return;
    }
    const subscription = await assignSubscription(sub.vendorId, {
      planId: plan.id,
      billingInterval: body.billingInterval || 'monthly',
      status: 'active',
      isTrial: false,
      isDemo: false,
      paymentStatus: body.paymentStatus === 'paid' ? 'manual' : (body.paymentStatus || 'manual'),
      adminNotes: `Demo subscription ${sub.id} converted to paid plan ${plan.name}`,
    }, req.authUser?.userId);
    // Retire the demo subscription so it stops appearing in demo management
    // and no longer triggers expiry reminders.
    await supersedeDemoSubscriptions(sub.vendorId, req.authUser?.userId, `Demo subscription ${sub.id} converted to paid plan ${plan.name}`);
    await recordSubscriptionHistory({
      vendorId: sub.vendorId,
      action: 'converted',
      fromPlanId: sub.planId,
      toPlanId: plan.id,
      actorId: req.authUser?.userId,
      notes: `Demo subscription ${sub.id} converted to paid subscription`,
    });
    invalidateEntitlementsCache(sub.vendorId);
    res.json({ subscription });
  });

  // Edit a demo subscription (expiry date / admin notes).
  app.patch('/api/admin/saas/demos/:subscriptionId', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const sub = (await listVendorSubscriptions()).find((s) => s.id === req.params.subscriptionId);
    if (!sub || !sub.isDemo) {
      res.status(404).json({ error: 'Demo subscription not found.' });
      return;
    }
    const body = req.body as { demoExpiresAt?: string; adminNotes?: string };
    const updates: Partial<VendorSubscription> = {};
    if (body.demoExpiresAt !== undefined) {
      const ms = Date.parse(body.demoExpiresAt);
      if (!Number.isFinite(ms)) {
        res.status(400).json({ error: 'demoExpiresAt must be a valid ISO date.' });
        return;
      }
      updates.demoExpiresAt = new Date(ms).toISOString();
      updates.trialEndsAt = updates.demoExpiresAt;
    }
    if (body.adminNotes !== undefined) updates.adminNotes = String(body.adminNotes).slice(0, 2000);
    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: 'Nothing to update — provide demoExpiresAt and/or adminNotes.' });
      return;
    }
    const subscription = await updateSubscription(sub.id, updates, req.authUser?.userId);
    await recordSubscriptionHistory({
      vendorId: sub.vendorId,
      action: 'updated',
      actorId: req.authUser?.userId,
      notes: updates.demoExpiresAt
        ? `Demo expiry set to ${updates.demoExpiresAt}${updates.adminNotes ? ` — ${updates.adminNotes}` : ''}`
        : updates.adminNotes,
    });
    invalidateEntitlementsCache(sub.vendorId);
    res.json({ subscription });
  });

  // End a demo account early — soft-cancels the demo subscription so the
  // vendor loses demo access. Vendor, users and history are preserved.
  app.delete('/api/admin/saas/demos/:subscriptionId', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const sub = (await listVendorSubscriptions()).find((s) => s.id === req.params.subscriptionId);
    if (!sub || !sub.isDemo) {
      res.status(404).json({ error: 'Demo subscription not found.' });
      return;
    }
    if (sub.status === 'cancelled') {
      res.json({ subscription: sub });
      return;
    }
    const subscription = await updateSubscription(sub.id, {
      status: 'cancelled',
      adminNotes: `Demo ended early via admin SaaS billing (${req.authUser?.userId || 'admin'})`,
    }, req.authUser?.userId);
    invalidateEntitlementsCache(sub.vendorId);
    res.json({ subscription });
  });

  app.get('/api/admin/saas/notifications', requireSuperAdmin, async (req, res) => {
    const notifications = await listSaasNotifications({
      kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
      vendorId: typeof req.query.vendorId === 'string' ? req.query.vendorId : undefined,
      channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      limit: Number(req.query.limit) || 100,
    });
    res.json({ notifications });
  });

  app.get('/api/admin/saas/jobs/status', requireSuperAdmin, async (_req, res) => {
    res.json({ job: await getSaasJobStatus() });
  });

  // ---- Operations console (Phase 10 Stage 3) ----
  app.get('/api/admin/saas/jobs', requireSuperAdmin, async (_req, res) => {
    res.json({ jobs: await listScheduledJobs() });
  });

  // Manual retry uses the SAME safe processor as cron — the persistent Mongo
  // lock makes concurrent/duplicate runs impossible and all inner steps are
  // idempotent (dedupeKeys + status-guarded updates).
  app.post('/api/admin/saas/jobs/run', requireSuperAdmin, async (_req, res) => {
    try {
      const result = await runSaasScheduledJobs('admin:manual');
      res.json({ result });
    } catch (err) {
      console.error('Manual SaaS job run failed:', (err as Error).message);
      res.status(500).json({ error: 'Job failed — see server logs.' });
    }
  });

  app.get('/api/admin/saas/operations/summary', requireSuperAdmin, async (_req, res) => {
    res.json(await getOperationsSummary());
  });

  // =========================================================================
  // FEATURE USAGE ANALYTICS (Module 9.4)
  // =========================================================================
  app.get('/api/admin/saas/usage/summary', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({
      summary: await getUsageSummary({
        from: q.from,
        to: q.to,
        planId: q.planId,
        vendorId: q.vendorId,
        featureKey: q.featureKey,
      }),
    });
  });

  app.get('/api/admin/saas/usage/vendors/:vendorId', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({
      detail: await getVendorUsageDetail(req.params.vendorId, { from: q.from, to: q.to }),
    });
  });

  // ---- Upgrade recommendations admin (Module 9.5) ----
  app.get('/api/admin/saas/recommendations', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({
      recommendations: await listPlanRecommendations({
        status: q.status,
        triggerType: q.triggerType,
        planId: q.planId,
        vendorId: q.vendorId,
        suggestedPlanId: q.suggestedPlanId,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    });
  });

  app.post('/api/admin/saas/recommendations/evaluate', requireSuperAdmin, async (req, res) => {
    const { vendorId } = req.body as { vendorId?: string };
    if (vendorId) {
      res.json({ result: await evaluateVendorUpgradeSuggestions(vendorId) });
      return;
    }
    res.json({ result: await evaluateAllUpgradeSuggestions() });
  });

  app.patch('/api/admin/saas/recommendations/:id', requireSuperAdmin, async (req, res) => {
    const { status } = req.body as { status?: string };
    const allowed = ['active', 'dismissed', 'accepted', 'expired'];
    if (!status || !allowed.includes(status)) {
      res.status(400).json({ error: 'status must be one of: ' + allowed.join(', ') });
      return;
    }
    const updated = await updatePlanRecommendationStatus(req.params.id, status as never);
    if (!updated) {
      res.status(404).json({ error: 'Recommendation not found.' });
      return;
    }
    res.json({ recommendation: updated });
  });

  // ---- Quotations (Module 9.6) — all money integer paise, computed server-side ----
  app.get('/api/admin/saas/quotations', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({
      quotations: await listQuotations({
        status: q.status,
        q: q.q,
        planId: q.planId,
        enquiryId: q.enquiryId,
        vendorId: q.vendorId,
        from: q.from,
        to: q.to,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    });
  });

  app.post('/api/admin/saas/quotations/calculate', requireSuperAdmin, async (req, res) => {
    const result = await previewQuotation(req.body as QuotationInput);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/saas/quotations', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await createQuotation(req.body as QuotationInput, req.authUser?.userId);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ quotation: result.quotation });
  });

  app.get('/api/admin/saas/quotations/:id', requireSuperAdmin, async (req, res) => {
    const q = await getQuotation(req.params.id);
    if (!q) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    res.json({ quotation: q });
  });

  app.patch('/api/admin/saas/quotations/:id', requireSuperAdmin, async (req, res) => {
    const result = await updateQuotation(req.params.id, req.body as QuotationInput);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ quotation: result.quotation });
  });

  app.delete('/api/admin/saas/quotations/:id', requireSuperAdmin, async (req, res) => {
    const result = await deleteQuotation(req.params.id);
    if (result.error) {
      res.status(result.deleted ? 200 : 409).json({ error: result.error });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/admin/saas/quotations/:id/duplicate', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await duplicateQuotation(req.params.id, req.authUser?.userId);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ quotation: result.quotation });
  });

  app.post('/api/admin/saas/quotations/:id/status', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const { action } = req.body as { action?: string };
    const allowed = ['send', 'accept', 'reject', 'expire', 'reopen'];
    if (!action || !allowed.includes(action)) {
      res.status(400).json({ error: `action must be one of: ${allowed.join(', ')}` });
      return;
    }
    const result = await transitionQuotation(req.params.id, action as never, req.authUser?.userId);
    if (result.error) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.json({ quotation: result.quotation });
  });

  app.post('/api/admin/saas/quotations/:id/convert', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const { vendorId, couponCode } = req.body as { vendorId?: string; couponCode?: string };
    const result = await convertQuotation(req.params.id, { vendorId, actorId: req.authUser?.userId, couponCode });
    if (result.error) {
      res.status(result.subscriptionId ? 409 : 400).json({ error: result.error, subscriptionId: result.subscriptionId });
      return;
    }
    res.json({ subscriptionId: result.subscriptionId, vendorId: result.vendorId, coupon: result.coupon, couponError: result.couponError });
  });

  // ---- SaaS subscription coupons (Module 9.7) — separate from restaurant coupons ----
  app.get('/api/admin/saas/coupons', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({ coupons: await listCoupons({ q: q.q, status: q.status, limit: q.limit ? Number(q.limit) : undefined }), stats: await couponStats() });
  });

  app.post('/api/admin/saas/coupons', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await createCoupon(req.body as CouponInput, req.authUser?.userId);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ coupon: result.coupon });
  });

  app.patch('/api/admin/saas/coupons/:id', requireSuperAdmin, async (req, res) => {
    const result = await updateCoupon(req.params.id, req.body as Partial<CouponInput>);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ coupon: result.coupon });
  });

  app.delete('/api/admin/saas/coupons/:id', requireSuperAdmin, async (req, res) => {
    const result = await deleteCoupon(req.params.id);
    if (result.error) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/admin/saas/coupons/:id/toggle', requireSuperAdmin, async (req, res) => {
    const { isActive } = req.body as { isActive?: boolean };
    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'isActive boolean required.' });
      return;
    }
    const coupon = await setCouponActive(req.params.id, isActive);
    if (!coupon) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    res.json({ coupon });
  });

  app.get('/api/admin/saas/coupons/redemptions', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json({
      redemptions: await listRedemptions({ couponId: q.couponId, vendorId: q.vendorId, limit: q.limit ? Number(q.limit) : undefined }),
    });
  });

  app.post('/api/admin/saas/coupons/validate', requireSuperAdmin, async (req, res) => {
    const { code, vendorId, planId, billingInterval, amountPaise } = req.body as {
      code?: string; vendorId?: string; planId?: string; billingInterval?: string; amountPaise?: number;
    };
    if (!code || !Number.isFinite(amountPaise)) {
      res.status(400).json({ error: 'code and amountPaise are required.' });
      return;
    }
    res.json({ validation: await validateCoupon({ code, vendorId, planId, billingInterval, amountPaise: Math.round(amountPaise!) }) });
  });

  // ---- SaaS revenue, MRR & payment ledger (Module 9.8) ----
  app.get('/api/admin/saas/revenue/overview', requireSuperAdmin, async (req, res) => {
    const [collected, mrr, projected] = await Promise.all([
      getCollectedRevenue({}),
      getContractedMrr(),
      getProjectedRevenue(30),
    ]);
    res.json({
      collected: collected.summary,
      mrr: {
        totalMrrPaise: mrr.totalMrrPaise,
        arrPaise: mrr.arrPaise,
        activePaidSubscriptions: mrr.activePaidSubscriptions,
        activeManualSubscriptions: mrr.activeManualSubscriptions,
        contributingCount: mrr.contributingCount,
      },
      projected30DaysPaise: projected.next30DaysPaise,
    });
  });

  app.get('/api/admin/saas/revenue/collected', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json(await getCollectedRevenue({
      from: q.from, to: q.to, vendorId: q.vendorId, planId: q.planId,
      method: q.method, status: q.status, limit: q.limit ? Number(q.limit) : undefined,
    }));
  });

  app.get('/api/admin/saas/revenue/mrr', requireSuperAdmin, async (_req, res) => {
    res.json(await getContractedMrr());
  });

  app.get('/api/admin/saas/revenue/projected', requireSuperAdmin, async (req, res) => {
    const days = Number((req.query as Record<string, string>).days) || 30;
    res.json(await getProjectedRevenue(days));
  });

  app.get('/api/admin/saas/revenue/trends', requireSuperAdmin, async (req, res) => {
    const months = Number((req.query as Record<string, string>).months) || 12;
    res.json(await getRevenueTrends(months));
  });

  app.get('/api/admin/saas/payments', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    res.json(await listSubscriptionPayments({
      status: q.status, vendorId: q.vendorId, subscriptionId: q.subscriptionId, q: q.q,
      from: q.from, to: q.to,
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
    }));
  });

  app.post('/api/admin/saas/payments', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await createSubscriptionPayment(req.body as PaymentInput, req.authUser?.userId);
    if (result.error) {
      res.status(result.error.startsWith('Duplicate') ? 409 : 400).json({ error: result.error });
      return;
    }
    res.status(201).json({ payment: result.payment });
  });

  // ---- Unified SaaS command center (Phase 10 Stage 1) ----
  app.get('/api/admin/saas/command-center', requireSuperAdmin, async (_req, res) => {
    res.json(await getCommandCenter());
  });

  app.get('/api/admin/saas/activity', requireSuperAdmin, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const page = q.page ? Number(q.page) : undefined;
    const pageSize = q.pageSize ? Number(q.pageSize) : undefined;
    if ((page !== undefined && (!Number.isInteger(page) || page < 1)) ||
        (pageSize !== undefined && (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100))) {
      res.status(400).json({ error: 'Invalid pagination parameters.' });
      return;
    }
    if ((q.from && Number.isNaN(Date.parse(q.from))) || (q.to && Number.isNaN(Date.parse(q.to)))) {
      res.status(400).json({ error: 'Invalid date filter.' });
      return;
    }
    const VALID_TYPES = new Set(['lead', 'demo', 'subscription', 'quotation', 'payment', 'coupon', 'job', 'system']);
    if (q.type && !VALID_TYPES.has(q.type)) {
      res.status(400).json({ error: 'Invalid activity type.' });
      return;
    }
    res.json(await getActivityFeed({ type: q.type, from: q.from, to: q.to, page, pageSize }));
  });

  app.get('/api/admin/saas/vendors/:vendorId/summary', requireSuperAdmin, async (req, res) => {
    const summary = await getVendorSummary(req.params.vendorId);
    if (!summary) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    res.json(summary);
  });

  app.patch('/api/admin/saas/payments/:id', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const { action, note } = req.body as { action?: string; note?: string };
    if (!action || !['confirm', 'fail', 'refund', 'void'].includes(action)) {
      res.status(400).json({ error: 'action must be confirm, fail, refund, or void.' });
      return;
    }
    const result = await transitionSubscriptionPayment(req.params.id, action as 'confirm' | 'fail' | 'refund' | 'void', req.authUser?.userId, note);
    if (result.error) {
      res.status(result.error.includes('Cannot') ? 409 : 400).json({ error: result.error });
      return;
    }
    res.json({ payment: result.payment });
  });

  // ---- Platform admin directory (for enquiry assignment) ----
  app.get('/api/admin/saas/admins', requireSuperAdmin, async (_req, res) => {
    res.json({ admins: await listPlatformAdmins() });
  });

  // ---- Demo enquiries ----
  app.get('/api/admin/saas/enquiries/stats', requireSuperAdmin, async (_req, res) => {
    res.json({ stats: await getDemoEnquiryStats() });
  });

  app.get('/api/admin/saas/enquiries/export', requireSuperAdmin, async (req, res) => {
    const { enquiries } = await listDemoEnquiries({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      page: 1,
      pageSize: 5000,
    });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['id', 'createdAt', 'name', 'restaurantName', 'phone', 'email', 'restaurantType', 'tableCount', 'city', 'preferredDemoDate', 'preferredContactMethod', 'currentSystem', 'selectedPlanId', 'status', 'priority', 'adminNotes', 'assignedTo', 'demoVendorId', 'source'];
    const rows = enquiries.map((e) =>
      [e.id, e.createdAt, e.name, e.restaurantName, e.phone, e.email, e.restaurantType, e.tableCount, e.city, e.preferredDemoDate, e.preferredContactMethod, e.currentSystem, e.selectedPlanId, e.status, e.priority, e.adminNotes, e.assignedTo, e.demoVendorId, e.source].map(esc).join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="demo-enquiries.csv"');
    res.send([header.join(','), ...rows].join('\n'));
  });

  app.get('/api/admin/saas/enquiries', requireSuperAdmin, async (req, res) => {
    const result = await listDemoEnquiries({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      leadSource: typeof req.query.leadSource === 'string' ? req.query.leadSource : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 20,
    });
    res.json(result);
  });

  app.get('/api/admin/saas/enquiries/:enquiryId', requireSuperAdmin, async (req, res) => {
    const enquiry = await getDemoEnquiry(req.params.enquiryId);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    res.json({ enquiry });
  });

  app.patch('/api/admin/saas/enquiries/:enquiryId', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = req.body as {
      status?: DemoEnquiryStatus;
      priority?: 'low' | 'normal' | 'high';
      adminNotes?: string;
      assignedTo?: string;
      statusNote?: string;
      leadSource?: LeadSource;
    };
    if (body.status && !isValidEnquiryStatus(body.status)) {
      res.status(400).json({ error: 'Invalid enquiry status.' });
      return;
    }
    if (body.leadSource && !isValidLeadSource(body.leadSource)) {
      res.status(400).json({ error: 'Invalid lead source.' });
      return;
    }
    if (body.assignedTo !== undefined && body.assignedTo !== '' && !(await isPlatformAdmin(body.assignedTo))) {
      res.status(400).json({ error: 'assignedTo must be a valid platform admin user id.' });
      return;
    }
    const enquiry = await updateDemoEnquiry(req.params.enquiryId, body, req.authUser?.userId);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    res.json({ enquiry });
  });

  app.delete('/api/admin/saas/enquiries/:enquiryId', requireSuperAdmin, async (req, res) => {
    const deleted = await deleteDemoEnquiry(req.params.enquiryId);
    if (!deleted) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // =========================================================================
  // LEAD MANAGEMENT (Phase 9.1) — DemoEnquiry is the canonical lead record.
  // =========================================================================
  app.get('/api/admin/saas/leads/stats', requireSuperAdmin, async (_req, res) => {
    res.json({ stats: await getLeadStats() });
  });

  // Manually create a lead (super admin). Bypasses the public 24h dedupe window.
  app.post('/api/admin/saas/leads', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = req.body as {
      name?: string;
      restaurantName?: string;
      phone?: string;
      email?: string;
      restaurantType?: string;
      tableCount?: number;
      city?: string;
      leadSource?: string;
      preferredContactMethod?: 'phone' | 'email' | 'whatsapp';
      currentSystem?: string;
      selectedPlanId?: string;
      message?: string;
      priority?: 'low' | 'normal' | 'high';
      adminNotes?: string;
      assignedTo?: string;
    };
    const name = (body.name || '').trim();
    const restaurantName = (body.restaurantName || '').trim();
    const phone = (body.phone || '').trim();
    const email = (body.email || '').trim().toLowerCase();
    if (!name || !restaurantName || !phone || !email) {
      res.status(400).json({ error: 'Name, restaurant name, phone and email are required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      res.status(400).json({ error: 'Please provide a valid phone number.' });
      return;
    }
    if (body.leadSource && !isValidLeadSource(body.leadSource)) {
      res.status(400).json({ error: 'Invalid lead source.' });
      return;
    }
    if (body.assignedTo && !(await isPlatformAdmin(body.assignedTo))) {
      res.status(400).json({ error: 'assignedTo must be a valid platform admin user id.' });
      return;
    }
    const plan = body.selectedPlanId ? await getSubscriptionPlan(body.selectedPlanId) : undefined;
    if (body.selectedPlanId && !plan) {
      res.status(400).json({ error: 'Selected plan not found.' });
      return;
    }
    const lead = await createDemoEnquiry(
      {
        name,
        restaurantName,
        phone,
        email,
        restaurantType: body.restaurantType,
        tableCount: body.tableCount,
        city: body.city,
        preferredContactMethod: body.preferredContactMethod,
        currentSystem: body.currentSystem,
        selectedPlanId: plan?.id,
        message: body.message,
        leadSource: (body.leadSource as DemoEnquiry['leadSource']) || 'other',
        priority: body.priority,
        adminNotes: body.adminNotes,
      },
      { manual: true, actorId: req.authUser?.userId }
    );
    if (!lead) {
      res.status(500).json({ error: 'Failed to create lead.' });
      return;
    }
    if (body.assignedTo) {
      await updateDemoEnquiry(lead.id, { assignedTo: body.assignedTo }, req.authUser?.userId);
      lead.assignedTo = body.assignedTo;
    }
    res.status(201).json({ lead });
  });

  // Convert a lead directly into a paying customer: creates the vendor
  // account (requiresSubscription) and optionally assigns a plan.
  app.post('/api/admin/saas/leads/:enquiryId/convert-customer', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const enquiry = await getDemoEnquiry(req.params.enquiryId);
    if (!enquiry) {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }
    if (isLeadConverted(enquiry)) {
      res.status(409).json({
        error: 'This lead is already converted.',
        vendorId: enquiry.demoVendorId,
        subscriptionId: enquiry.convertedSubscriptionId,
      });
      return;
    }
    const body = req.body as {
      planId?: string;
      billingInterval?: BillingInterval;
      username?: string;
      email?: string;
      password?: string;
      tableCount?: number;
    };
    const plan = body.planId ? await getSubscriptionPlan(body.planId) : undefined;
    if (body.planId && !plan) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }
    if (body.billingInterval && !['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time'].includes(body.billingInterval)) {
      res.status(400).json({ error: 'Invalid billing interval.' });
      return;
    }

    const suffix = Date.now().toString(36);
    const slugBase = enquiry.restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'restaurant';
    let slug = `${slugBase}-${suffix}`;
    if (await getVendorBySlug(slug)) slug = `${slugBase}-${suffix}-${Math.random().toString(36).slice(2, 5)}`;
    const username = (body.username || `${slugBase}.${suffix}`).trim().toLowerCase();
    const email = (body.email || enquiry.email || `owner+${suffix}@tablecraft.local`).trim().toLowerCase();
    const password = body.password || `Cust-${Math.random().toString(36).slice(2, 10)}!Tc`;

    const credCheck = await findVendorByCredential(username) || await findVendorByCredential(email);
    if (credCheck) {
      res.status(409).json({ error: 'Generated credentials collide with an existing account. Retry.' });
      return;
    }

    const vendorId = `v-${suffix}`;
    const now = new Date().toISOString();
    const tableTotal = Math.min(Math.max(Number(body.tableCount) || enquiry.tableCount || 6, 1), 60);

    const customerVendor: Vendor = {
      id: vendorId,
      slug,
      status: 'active',
      loginEmail: email,
      loginUsername: username,
      passwordHash: hashPassword(password),
      requiresSubscription: true,
      entitlements: {
        whatsappAlerts: true,
        emailAlerts: true,
        collectPhone: true,
        collectEmail: true,
        sidebarModules: allModulesEnabled(),
      },
      settings: {
        restaurantName: enquiry.restaurantName,
        logoUrl: '',
        tagline: 'Freshly prepared dishes & effortless table ordering',
        cuisineType: enquiry.restaurantType || 'Modern Dining',
        phone: enquiry.phone || '+91 98000 00000',
        supportEmail: email,
        address: enquiry.city ? `${enquiry.city}` : 'City Center',
        gstin: '29CUS0000A1Z5',
        currencySymbol: '₹',
        taxPercentage: 5,
        primaryColor: '#0F172A',
        secondaryColor: '#0D9488',
        themeMode: 'light',
        heroBannerUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
        openingHours: '10:00 AM – 11:00 PM Daily',
        vendorWhatsappEnabled: true,
        vendorEmailEnabled: true,
        orderTypes: defaultOrderTypes(),
        paymentMethods: defaultPaymentMethods(`${slug.replace(/[^a-z0-9]/g, '')}@upi`),
        seo: defaultVendorSeo(enquiry.restaurantName, enquiry.restaurantType || 'Modern Dining', '', ''),
        menuCategories: ['Starters', 'Main Course', 'Beverages'],
        specialOffers: [],
        offerPopup: { ...defaultVendorOfferPopup(enquiry.restaurantName, slug, ''), enabled: false },
      },
      createdAt: now,
      updatedAt: now,
    };

    const initialTables: DiningTable[] = Array.from({ length: tableTotal }, (_, i) => ({
      id: `t-${vendorId}-${i + 1}`,
      vendorId,
      number: `T${i + 1}`,
      label: `Table ${i + 1}`,
      capacity: i % 2 === 0 ? 4 : 2,
      zone: 'Main Hall',
      status: 'vacant',
      activeOrderIds: [],
    }));

    const created = await addVendor(customerVendor, initialTables, []);

    // Optional plan assignment — paymentStatus 'manual' = admin-confirmed,
    // never counted as collected revenue (Phase 9.8 tracks real payments).
    const subscription = plan
      ? await assignSubscription(vendorId, {
          planId: plan.id,
          billingInterval: body.billingInterval || 'monthly',
          status: 'active',
          isTrial: false,
          paymentStatus: 'manual',
          adminNotes: `Lead ${enquiry.id} converted to customer`,
        }, req.authUser?.userId)
      : null;

    await markEnquiryConverted(enquiry.id, vendorId, req.authUser?.userId, subscription?.id);
    await recordSubscriptionHistory({
      vendorId,
      action: 'converted',
      toPlanId: plan?.id,
      actorId: req.authUser?.userId,
      notes: `Lead ${enquiry.id} (${enquiry.restaurantName}) converted to customer account`,
    });
    invalidateEntitlementsCache(vendorId);
    broadcastEvent({ type: 'vendor:created', vendorId, payload: created }, ['admin']);

    res.status(201).json({
      vendor: sanitizeVendor(created),
      subscription,
      credentials: { username, email, password }, // shown once to the admin
    });
  });

  // ---- Demo account provisioning & conversion ----
  app.post('/api/admin/saas/enquiries/:enquiryId/provision-demo', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const enquiry = await getDemoEnquiry(req.params.enquiryId);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    if (enquiry.demoVendorId) {
      res.status(409).json({ error: 'A demo account was already provisioned for this enquiry.', vendorId: enquiry.demoVendorId });
      return;
    }
    const body = req.body as {
      planId?: string;
      accessDays?: number;
      username?: string;
      email?: string;
      password?: string;
      tableCount?: number;
      sampleData?: boolean;
    };

    const plan = body.planId ? await getSubscriptionPlan(body.planId) : undefined;
    if (body.planId && !plan) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }

    const saas = await getSaasSettings();
    const accessDays = Math.max(1, Math.min(90, Math.floor(Number(body.accessDays) || saas.demoAccessDays)));

    // Generate isolated demo credentials (never publicly exposed defaults).
    const suffix = Date.now().toString(36);
    const restaurantName = `${enquiry.restaurantName} (Demo)`;
    const slugBase = enquiry.restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'demo';
    let slug = `${slugBase}-demo-${suffix}`;
    if (await getVendorBySlug(slug)) slug = `${slugBase}-demo-${suffix}-${Math.random().toString(36).slice(2, 5)}`;
    const username = (body.username || `demo.${slugBase}.${suffix}`).trim().toLowerCase();
    const email = (body.email || `demo+${suffix}@tablecraft.local`).trim().toLowerCase();
    const password = body.password || `Demo-${Math.random().toString(36).slice(2, 10)}!Tc`;

    const credCheck = await findVendorByCredential(username) || await findVendorByCredential(email);
    if (credCheck) {
      res.status(409).json({ error: 'Generated demo credentials collide with an existing account. Retry.' });
      return;
    }

    const vendorId = `v-demo-${suffix}`;
    const now = new Date().toISOString();
    const tableTotal = Math.min(Math.max(Number(body.tableCount) || enquiry.tableCount || 6, 1), 30);

    const demoVendor: Vendor = {
      id: vendorId,
      slug,
      status: 'active',
      loginEmail: email,
      loginUsername: username,
      passwordHash: hashPassword(password),
      requiresSubscription: true,
      entitlements: {
        whatsappAlerts: true,
        emailAlerts: true,
        collectPhone: true,
        collectEmail: true,
        sidebarModules: allModulesEnabled(),
      },
      settings: {
        restaurantName,
        logoUrl: '',
        tagline: 'Interactive product demo — sample data only',
        cuisineType: enquiry.restaurantType || 'Modern Dining',
        phone: enquiry.phone || '+91 98000 00000',
        supportEmail: 'demo@tablecraft.local',
        address: enquiry.city ? `${enquiry.city}` : 'Demo City',
        gstin: '29DEM0000A1Z5',
        currencySymbol: '₹',
        taxPercentage: 5,
        primaryColor: '#0F172A',
        secondaryColor: '#0D9488',
        themeMode: 'light',
        heroBannerUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
        openingHours: '10:00 AM – 11:00 PM Daily',
        vendorWhatsappEnabled: true,
        vendorEmailEnabled: true,
        orderTypes: defaultOrderTypes(),
        paymentMethods: defaultPaymentMethods(`${slug.replace(/[^a-z0-9]/g, '')}@upi`),
        seo: defaultVendorSeo(restaurantName, enquiry.restaurantType || 'Modern Dining', 'Interactive product demo', ''),
        menuCategories: ['Starters', 'Main Course', 'Beverages'],
        specialOffers: [],
        offerPopup: { ...defaultVendorOfferPopup(restaurantName, slug, ''), enabled: false },
      },
      createdAt: now,
      updatedAt: now,
    };

    const initialTables: DiningTable[] = Array.from({ length: tableTotal }, (_, i) => ({
      id: `t-${vendorId}-${i + 1}`,
      vendorId,
      number: `T${i + 1}`,
      label: `Table ${i + 1}`,
      capacity: i % 2 === 0 ? 4 : 2,
      zone: 'Demo Hall',
      status: 'vacant',
      activeOrderIds: [],
    }));

    const created = await addVendor(demoVendor, initialTables, []);

    // Demo subscription: expires automatically after accessDays.
    const subscription = await assignSubscription(vendorId, {
      planId: plan?.id,
      billingInterval: 'monthly',
      status: 'trial',
      isTrial: true,
      isDemo: true,
      demoAccessDays: accessDays,
      paymentStatus: 'trial',
      adminNotes: `Demo account provisioned from enquiry ${enquiry.id}`,
    }, req.authUser?.userId);

    if (body.sampleData) {
      const samples: Partial<MenuItem>[] = [
        { name: 'Woodfire Margherita Pizza', description: 'San Marzano tomato, fresh mozzarella, basil', category: 'Main Course', price: 349, dietary: 'veg', available: true, prepTimeMins: 18, imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg' },
        { name: 'Truffle Pasta', description: 'Creamy truffle alfredo with parmesan', category: 'Main Course', price: 429, dietary: 'veg', available: true, prepTimeMins: 15, imageUrl: '/src/assets/images/dish_truffle_pasta_1796549761106.jpg' },
        { name: 'Smash Burger', description: 'Double patty, cheddar, house sauce', category: 'Main Course', price: 299, dietary: 'non_veg', available: true, prepTimeMins: 12, imageUrl: '/src/assets/images/dish_smash_burger_1796549761486.jpg' },
        { name: 'Matcha Latte', description: 'Ceremonial grade matcha, oat milk', category: 'Beverages', price: 179, dietary: 'vegan', available: true, prepTimeMins: 5, imageUrl: '/src/assets/images/dish_matcha_latte_1796549760961.jpg' },
      ];
      for (const s of samples) {
        await addMenuItem({
          id: `mi-${vendorId}-${Math.random().toString(36).slice(2, 8)}`,
          vendorId,
          name: s.name!,
          description: s.description || '',
          category: s.category || 'Main Course',
          price: s.price || 0,
          dietary: (s.dietary as DietaryType) || 'veg',
          dietaryTags: [],
          imageUrl: s.imageUrl || '',
          available: true,
          prepTimeMins: s.prepTimeMins || 10,
          modifiers: [],
        });
      }
    }

    await markEnquiryDemoProvisioned(enquiry.id, vendorId, req.authUser?.userId);
    invalidateEntitlementsCache(vendorId);
    broadcastEvent({ type: 'vendor:created', vendorId, payload: created }, ['admin']);

    res.status(201).json({
      vendor: sanitizeVendor(created),
      subscription,
      demoAccessDays: accessDays,
      credentials: { username, email, password }, // shown once to the admin
    });
  });

  app.post('/api/admin/saas/enquiries/:enquiryId/convert', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const enquiry = await getDemoEnquiry(req.params.enquiryId);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    const vendorId = enquiry.demoVendorId || (req.body as { vendorId?: string }).vendorId;
    if (!vendorId) {
      res.status(400).json({ error: 'No demo vendor linked to this enquiry. Provision a demo account first or pass vendorId.' });
      return;
    }
    const vendor = await getVendorById(vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const body = req.body as { planId?: string; billingInterval?: BillingInterval; periodDays?: number; paymentStatus?: 'unpaid' | 'paid' | 'manual' };
    if (!body.planId) {
      res.status(400).json({ error: 'planId is required to convert to a paid plan.' });
      return;
    }
    const plan = await getSubscriptionPlan(body.planId);
    if (!plan) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }
    const subscription = await assignSubscription(vendorId, {
      planId: plan.id,
      billingInterval: body.billingInterval || 'monthly',
      status: 'active',
      isTrial: false,
      isDemo: false,
      periodDays: body.periodDays,
      paymentStatus: body.paymentStatus || 'manual', // manual activation only — no fake payment confirmation
      adminNotes: `Converted from demo enquiry ${enquiry.id}`,
    }, req.authUser?.userId);
    await supersedeDemoSubscriptions(vendorId, req.authUser?.userId, `Demo enquiry ${enquiry.id} converted to paid subscription`);
    await recordSubscriptionHistory({
      vendorId,
      action: 'converted',
      toPlanId: plan.id,
      actorId: req.authUser?.userId,
      notes: `Demo enquiry ${enquiry.id} converted to paid subscription`,
    });
    await markEnquiryConverted(enquiry.id, vendorId, req.authUser?.userId);
    invalidateEntitlementsCache(vendorId);
    res.json({ subscription });
  });

  // =========================================================================
  // SAAS CRON (Vercel Cron → persistent Mongo-backed job processor)
  // =========================================================================
  // Invoked by Vercel Cron (vercel.json) or manually with CRON_SECRET.
  // Vercel automatically sends `Authorization: Bearer $CRON_SECRET`.
  app.get('/api/cron/saas', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || secret.trim().length < 16) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const auth = req.headers.authorization || '';
    const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.headers['x-cron-secret'] || '').trim();
    const providedBuf = Buffer.from(provided);
    const secretBuf = Buffer.from(secret);
    const ok = providedBuf.length === secretBuf.length && crypto.timingSafeEqual(providedBuf, secretBuf);
    if (!ok) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const result = await runSaasScheduledJobs('vercel-cron');
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('SaaS cron job failed:', (err as Error).message);
      res.status(500).json({ ok: false, error: 'Job failed — see server logs.' });
    }
  });

  // =========================================================================
  // PUBLIC SAAS ENDPOINTS (pricing + demo enquiries)
  // =========================================================================
  app.get('/api/public/pricing', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    res.json(await getPublicPricingPayload());
  });

  // Persistent rate limit (MongoDB-backed — shared across serverless instances).
  app.post('/api/public/demo-enquiries', async (req, res) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('demo-enquiry', ip, 5, 10 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    // Honeypot: bots fill hidden "website" field.
    if (typeof body.website === 'string' && body.website.trim()) {
      res.status(201).json({ ok: true });
      return;
    }

    const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const name = str(body.name, 120);
    const restaurantName = str(body.restaurantName, 160);
    const phone = str(body.phone, 30);
    const email = str(body.email, 160).toLowerCase();
    if (!name || !restaurantName || !phone || !email) {
      res.status(400).json({ error: 'Name, restaurant name, phone and email are required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      res.status(400).json({ error: 'Please provide a valid phone number.' });
      return;
    }

    const enquiry = await createDemoEnquiry({
      name,
      restaurantName,
      phone,
      email,
      restaurantType: str(body.restaurantType, 80) || undefined,
      tableCount: Number(body.tableCount) || undefined,
      city: str(body.city, 80) || undefined,
      preferredDemoDate: str(body.preferredDemoDate, 40) || undefined,
      preferredContactMethod: ['phone', 'email', 'whatsapp'].includes(String(body.preferredContactMethod))
        ? (body.preferredContactMethod as 'phone' | 'email' | 'whatsapp')
        : undefined,
      currentSystem: str(body.currentSystem, 120) || undefined,
      selectedPlanId: str(body.selectedPlanId, 60) || undefined,
      message: str(body.message, 2000) || undefined,
      source: str(body.source, 60) || 'landing_page',
    });

    if (!enquiry) {
      // Duplicate within 24h — acknowledge silently to avoid leaking/enumeration.
      res.status(201).json({ ok: true, duplicate: true });
      return;
    }
    res.status(201).json({ ok: true, enquiryId: enquiry.id });
  });

  app.get('/api/realtime/events', async (req, res) => {
    const rawRooms = typeof req.query.rooms === 'string' ? req.query.rooms.split(',') : [];
    const sinceTs = Number(req.query.since);
    const since =
      Number.isFinite(sinceTs) && sinceTs > 0 ? new Date(sinceTs) : new Date(Date.now() - 60_000);

    const auth = req.headers.authorization;
    const user = auth?.startsWith('Bearer ') ? verifySessionToken(auth.slice(7).trim()) : null;
    const allowedRooms = rawRooms
      .map((r) => r.trim())
      .filter((r) => {
        if (!r || r.length > 120) return false;
        if (r === 'admin') return user?.role === 'super_admin';
        if (r.startsWith('vendor:')) {
          return user?.role === 'vendor' && user.vendorId === r.slice('vendor:'.length);
        }
        return r.startsWith('public:') || r.startsWith('order:');
      })
      .slice(0, 20);

    if (allowedRooms.length === 0) {
      res.json({ events: [], serverTime: Date.now() });
      return;
    }

    const now = Date.now();
    const events = await fetchEventsSince(allowedRooms, since, new Date(now));
    res.json({ events, serverTime: now });
  });

  // =========================================================================
  // PUBLIC QR MENU & LIVE ORDER TRACKER ROUTES (/r/:vendorSlug)
  // Pre-serialized JSON caches eliminate stringify overhead under 1,000+ RPS
  // =========================================================================
  app.get('/api/public/platform', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=30');
    const cached = getPublicPlatformJsonCache();
    if (cached) {
      res.type('application/json').send(cached);
      return;
    }
    const platformSettings = await getPlatformSettings();
    const json = setPublicPlatformJsonCache({ platformSettings });
    res.type('application/json').send(json);
  });

  // Public login-page branding. Optional ?vendor=<slug> resolves that tenant's
  // published branding (falling back per-field to platform, then defaults).
  // Exposes display content only — drafts and internal settings are never read.
  app.get('/api/public/login-branding', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    const vendorSlug = typeof req.query.vendor === 'string' ? req.query.vendor.trim().toLowerCase() : '';
    const [platformSettings, vendor] = await Promise.all([
      getPlatformSettings(),
      vendorSlug ? getVendorBySlug(vendorSlug) : Promise.resolve(undefined),
    ]);
    const platformBranding = platformSettings.loginBranding || null;
    const vendorBranding = vendor?.settings.loginBranding || null;
    const branding = resolveLoginBranding(platformBranding, vendorBranding);
    const source = hasOwnBranding(vendorBranding)
      ? 'vendor'
      : hasOwnBranding(platformBranding)
        ? 'platform'
        : 'default';
    const out: PublicLoginBrandingResponse = {
      branding,
      source,
      ...(vendor ? { vendorSlug: vendor.slug } : {}),
    };
    res.json(out);
  });

  // Shared public-storefront payload builder — used by both the JSON API and
  // the prerendered /r/:slug HTML shell so they can never diverge.
  const buildPublicStorefrontPayload = async (slug: string) => {
    const cached = getPublicCache(slug);
    if (cached) return JSON.parse(cached) as Record<string, unknown> | null;
    const vendor = await getVendorBySlug(slug);
    if (!vendor) return null;
    const [allMenuItems, tables, publishedReviews, reviewStats] = await Promise.all([
      listMenuItems(vendor.id),
      listTables(vendor.id),
      listPublishedReviews(vendor.id, 50),
      getPublishedReviewStats(vendor.id),
    ]);
    // Combo-only components are never exposed as standalone public items —
    // they only ship inside combos, resolved below into `comboParts`.
    const menuItems = toPublicMenuItems(allMenuItems);
    const comboParts = buildComboParts(allMenuItems, menuItems);
    const payload = {
      vendor: buildPublicVendorProfile(vendor),
      menuItems,
      comboParts,
      tables: tables.map((t) => ({ id: t.id, number: t.number, label: t.label, zone: t.zone })),
      reviews: publishedReviews.map(publicReviewPayload),
      reviewSummary: reviewStats,
    };
    setPublicCache(slug, payload);
    return payload as Record<string, unknown>;
  };

  app.get('/api/public/vendors', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=30');
    const cached = getPublicVendorsListJsonCache();
    if (cached) {
      res.type('application/json').send(cached);
      return;
    }
    const vendors = await listVendors();
    const active = vendors.filter((v) => v.status === 'active').map(buildPublicVendorProfile);
    const json = setPublicVendorsListJsonCache({ vendors: active });
    res.type('application/json').send(json);
  });

  app.get('/api/public/vendors/:slug', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=30');
    try {
      const payload = await buildPublicStorefrontPayload(req.params.slug);
      if (!payload) {
        res.status(404).json({ error: 'Restaurant storefront not found.' });
        return;
      }
      res.type('application/json').send(JSON.stringify(payload));
    } catch {
      res.status(500).json({ error: 'Failed to load storefront.' });
    }
  });

  // =========================================================================
  // PRERENDERED QR MENU SHELL — serves dist/index.html with the vendor's
  // public storefront payload inlined, so the menu can paint before the
  // client-side API waterfall completes. Routed here via the /r/:slug
  // rewrite in vercel.json; the SPA still hydrates and refetches normally.
  // =========================================================================
  let prerenderShellCache: string | null = null;
  const getPrerenderShell = (): string | null => {
    if (prerenderShellCache === null) {
      try {
        prerenderShellCache = fs.readFileSync(
          path.resolve(process.cwd(), 'dist', 'index.html'),
          'utf8'
        );
      } catch {
        prerenderShellCache = '';
      }
    }
    return prerenderShellCache || null;
  };

  const escapeHtmlText = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const inlineJsonForScript = (value: unknown): string =>
    JSON.stringify(value).replace(/</g, '\\u003c');

  const servePrerenderedQrMenu = async (req: express.Request, res: express.Response) => {
    const shell = getPrerenderShell();
    if (!shell) {
      // No built frontend (e.g. dev mode) — let the normal SPA flow handle it.
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    const slug = String(req.params.slug || '');
    try {
      const payload = await buildPublicStorefrontPayload(slug);
      if (!payload) {
        // Unknown vendor — serve the plain shell; the SPA renders its own
        // not-found state after hydration.
        res.send(shell);
        return;
      }
      const vendorSettings = (payload.vendor as { settings?: Record<string, unknown> } | undefined)
        ?.settings;
      const restaurantName =
        typeof vendorSettings?.restaurantName === 'string' ? vendorSettings.restaurantName : '';
      const heroBannerUrl =
        typeof vendorSettings?.heroBannerUrl === 'string' ? vendorSettings.heroBannerUrl : '';
      const cuisineType =
        typeof vendorSettings?.cuisineType === 'string' ? vendorSettings.cuisineType : '';

      const injections: string[] = [
        `<script>window.__TC_STOREFRONT__=${inlineJsonForScript({
          slug: slug.toLowerCase(),
          data: payload,
        })};</script>`,
      ];
      // Same-origin hero images can be preloaded so the LCP image starts
      // downloading during JS parse instead of after hydration.
      if (heroBannerUrl.startsWith('/')) {
        injections.push(`<link rel="preload" as="image" href="${escapeHtmlText(heroBannerUrl)}" />`);
      }

      let html = shell.replace('</head>', `${injections.join('\n')}\n</head>`);
      if (restaurantName) {
        const title = `${restaurantName}${cuisineType ? ` — ${cuisineType}` : ''} | Order Online`;
        html = html.replace(
          /<title>[^<]*<\/title>/,
          `<title>${escapeHtmlText(title)}</title>`
        );
        const metaDescription = `Order from ${restaurantName}${
          cuisineType ? ` (${cuisineType})` : ''
        } — view the menu, customize your order and pay securely.`;
        html = html.replace(
          /<meta name="description" content="[^"]*" \/>/,
          `<meta name="description" content="${escapeHtmlText(metaDescription)}" />`
        );
      }
      res.send(html);
    } catch {
      // Never break the menu: fall back to the plain SPA shell.
      res.send(shell);
    }
  };

  app.get('/api/page/r/:slug', servePrerenderedQrMenu);
  // Vercel catch-all functions only filesystem-match single /api segments, so
  // vercel.json rewrites /r/:slug to /api/[...path]; req.url keeps the
  // original /r/:slug path, which this route handles. Production-only so the
  // Vite dev server keeps serving the SPA for /r/* paths.
  if (process.env.NODE_ENV === 'production') {
    app.get('/r/:slug', servePrerenderedQrMenu);
  }

  app.get('/api/public/payment-config', (_req, res) => {
    res.json(getPublicPaymentCapabilities());
  });

  // Resolve the guest's persistent session (if any) so offer identity includes
  // the server-issued session id in addition to the submitted contact details.
  const offerSessionIdentity = async (vendorId: string, req: express.Request) => {
    const session = await resolveCustomerSession(vendorId, req).catch(() => undefined);
    return { customerSessionId: session?.id };
  };

  const offerIdentityFromBody = (
    body: { name?: string; phone?: string; email?: string },
    sessionIdentity: { customerSessionId?: string }
  ) => ({
    customerName: typeof body.name === 'string' ? body.name : undefined,
    customerPhone: typeof body.phone === 'string' ? body.phone : undefined,
    customerEmail: typeof body.email === 'string' ? body.email : undefined,
    customerSessionId: sessionIdentity.customerSessionId,
  });

  // Per-offer usage status for the storefront bell badge — reflects which
  // offers the current guest has already exhausted (per-customer limits).
  // POST body keeps guest contact hints out of URLs/logs.
  app.post('/api/public/vendors/:slug/offer-statuses', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('offer-statuses', `${vendor.id}:${ip}`, 120, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const body = (req.body || {}) as { name?: string; phone?: string; email?: string };
    const sessionIdentity = await offerSessionIdentity(vendor.id, req);
    const statuses = await getPublicOfferStatuses({
      vendor,
      identity: offerIdentityFromBody(body, sessionIdentity),
    });
    res.json({ statuses });
  });

  // Offer Center: full offer cards (available / claimed / used / expired)
  // plus the guest's redemption history for this restaurant.
  app.post('/api/public/vendors/:slug/offers', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('offer-center', `${vendor.id}:${ip}`, 120, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const body = (req.body || {}) as { name?: string; phone?: string; email?: string };
    const sessionIdentity = await offerSessionIdentity(vendor.id, req);
    const identity = offerIdentityFromBody(body, sessionIdentity);
    const [offers, history] = await Promise.all([
      getPublicOfferCenter({ vendor, identity }),
      getCustomerOfferHistory({ vendor, identity }),
    ]);
    res.json({ offers, history });
  });

  // Claim/save a coupon from the Offer Center. Idempotent per customer
  // identity; never consumes a redemption slot.
  app.post('/api/public/vendors/:slug/offers/claim', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('offer-claim', `${vendor.id}:${ip}`, 60, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const body = req.body as { code?: string; name?: string; phone?: string; email?: string };
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase().slice(0, 40) : '';
    if (!code) {
      res.status(400).json({ error: 'Promo code is required.' });
      return;
    }
    // Guests always get a session so claims/redemptions share one identity.
    const { session } = await ensureCustomerSession(vendor.id, req, res);
    const result = await claimOffer({
      vendor,
      code,
      identity: {
        customerName: typeof body.name === 'string' ? body.name : undefined,
        customerPhone: typeof body.phone === 'string' ? body.phone : undefined,
        customerEmail: typeof body.email === 'string' ? body.email : undefined,
        customerSessionId: session.id,
      },
    });
    if (!result.ok) {
      res.status(400).json({ error: result.reason });
      return;
    }
    res.json({ ok: true, alreadyClaimed: result.alreadyClaimed });
  });

  // Read-only promo validation for checkout previews. Never consumes a
  // redemption — slots are only reserved when an order/payment is created.
  app.post('/api/public/vendors/:slug/offers/validate', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('offer-validate', `${vendor.id}:${ip}`, 60, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const body = req.body as {
      code?: string;
      subtotal?: number;
      name?: string;
      phone?: string;
      email?: string;
    };
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase().slice(0, 40) : '';
    const subtotal = Math.max(0, Number(body.subtotal) || 0);
    if (!code) {
      res.status(400).json({ error: 'Promo code is required.' });
      return;
    }
    const sessionIdentity = await offerSessionIdentity(vendor.id, req);
    const result = await validateOfferForCustomer({
      vendor,
      code,
      subtotal,
      identity: offerIdentityFromBody(body, sessionIdentity),
    });
    // Per-customer counters are private — never expose them to anonymous
    // callers (they would leak whether an identity has redeemed an offer).
    const { customerUsed: _cu, customerRemaining: _cr, ...publicResult } = result;
    res.json(publicResult);
  });

  // =========================================================================
  // CUSTOMER SESSION CONTINUITY (QR-menu guests)
  // A persistent, vendor-scoped session lets a customer close the browser and
  // later recover their orders via "My Orders". Only a SHA-256 hash of the
  // bearer token is stored server-side; the raw token is returned once.
  // =========================================================================
  app.post('/api/public/vendors/:slug/session', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('cust-session', `${vendor.id}:${ip}`, 30, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const { session, token } = await ensureCustomerSession(vendor.id, req, res);
    res.json({
      ok: true,
      expiresAt: session.expiresAt.toISOString(),
      // Raw token is only ever returned at creation — never logged or re-sent.
      ...(token ? { token } : {}),
    });
  });

  // Revoke the caller's own session (e.g. shared device sign-out). Orders
  // already placed are unaffected — they reference the session by id.
  app.delete('/api/public/vendors/:slug/session', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const session = await resolveCustomerSession(vendor.id, req);
    if (!session) {
      res.status(401).json({ error: 'No active customer session.' });
      return;
    }
    await revokeCustomerSession(session.id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true });
  });

  app.get('/api/public/vendors/:slug/orders', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const session = await resolveCustomerSession(vendor.id, req);
    if (!session) {
      res.status(401).json({ error: 'No active customer session. Please reopen the menu and place an order.' });
      return;
    }
    const orders = await listOrdersByCustomerSession(vendor.id, session.id, 50);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ orders: orders.map(publicOrderPayload) });
  });

  // Secure per-order recovery for other devices / cleared storage. The
  // tracking token is a 192-bit random value shown once at checkout; only its
  // hash is stored, so order ids/numbers alone can never authorize access.
  app.get('/api/public/orders/track/:token', async (req, res) => {
    const token = String(req.params.token || '');
    if (!/^tkt_[A-Za-z0-9_-]{20,64}$/.test(token)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const allowed = await checkPersistentRateLimit('order-track', ip, 60, 60 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    const order = await getOrderByTrackTokenHash(hashCustomerSessionToken(token));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const vendor = await getVendorById(order.vendorId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ order: publicOrderPayload(order), vendor: vendor ? buildPublicVendorProfile(vendor) : null });
  });

  app.post('/api/public/vendors/:slug/payment-intent', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable for online ordering.' });
      return;
    }

    const body = req.body as PublicOrderRequestBody;
    // Resolve the customer session BEFORE draft computation so promo
    // validation sees the same verified identity that reservation will use.
    const { session, token: mintedSessionToken } = await ensureCustomerSession(vendor.id, req, res);
    const { draft, error, status } = await computeVendorOrderDraft(vendor, body, session);
    if (!draft) {
      res.status(status || 400).json({ error: error || 'Invalid order details.' });
      return;
    }
    if (draft.paymentMethod !== 'upi' && draft.paymentMethod !== 'card') {
      res.status(400).json({ error: 'Cash orders do not require an online payment gateway session.' });
      return;
    }

    // Bind the order to the customer's persistent session so it survives
    // browser restarts ("My Orders"). The draft is persisted inside the
    // payment intent, carrying the linkage through verification.
    draft.customerSessionId = session.id;

    try {
      const intent = await createGatewayIntent(vendor, draft);
      // sessionToken is only present when a NEW session was minted — the
      // client stores it so "My Orders" works even cross-origin.
      res.status(201).json({ ...intent, sessionToken: mintedSessionToken });
    } catch (err) {
      const e = err as { status?: number; message?: string };
      res
        .status(typeof e?.status === 'number' ? e.status : 502)
        .json({ error: e?.message || 'Could not initialize payment gateway.' });
    }
  });

  app.post('/api/public/vendors/:slug/payment-verify', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable for online ordering.' });
      return;
    }

    const payload = req.body as VerifyGatewayPayload;
    if (!payload?.intentId || !payload?.clientToken) {
      res.status(400).json({ error: 'Missing payment session credentials.' });
      return;
    }

    try {
      const result = await verifyAndFinalizeGatewayPayment(vendor, payload);
      if (!result.order) {
        res.status(result.status || 400).json({ error: result.error || 'Payment verification failed.' });
        return;
      }
      res.status(201).json({ order: result.order, bill: result.bill, trackingToken: result.trackingToken });
    } catch (err) {
      const e = err as { status?: number; name?: string; message?: string };
      if (e?.name === 'OfferLimitError') {
        res.status(400).json({ error: e.message || 'This offer could not be applied.' });
        return;
      }
      res.status(500).json({ error: (err as Error).message || 'Payment verification error.' });
    }
  });

  app.post('/api/public/vendors/:slug/orders', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable for online ordering.' });
      return;
    }

    const body = req.body as PublicOrderRequestBody;
    // Resolve the customer session BEFORE draft computation so promo
    // validation sees the same verified identity that reservation will use.
    const { session, token: mintedSessionToken } = await ensureCustomerSession(vendor.id, req, res);
    const { draft, error, status } = await computeVendorOrderDraft(vendor, body, session);
    if (!draft) {
      res.status(status || 400).json({ error: error || 'Invalid order details.' });
      return;
    }

    if (draft.paymentMethod !== 'cash') {
      res.status(402).json({
        error: `${draft.paymentMethod.toUpperCase()} orders require payment verification through the payment gateway.`,
      });
      return;
    }

    // Bind the order to the customer's persistent session (created or
    // recovered via cookie/header) so it can be tracked after the browser
    // is closed and reopened.
    draft.customerSessionId = session.id;

    try {
      const { order, bill, trackingToken } = await finalizePublicOrder({
        vendor,
        draft,
        paymentStatus: 'unpaid',
        paymentGateway: 'cash',
      });

      void trackFeatureUsage(vendor.id, 'online_ordering', 'order_placed');
      void trackFeatureUsage(vendor.id, 'order_management', 'order_placed');
      res.status(201).json({ order, bill, trackingToken, sessionToken: mintedSessionToken });
    } catch (err) {
      const e = err as { status?: number; name?: string; message?: string };
      if (e?.name === 'OfferLimitError') {
        res.status(400).json({ error: e.message || 'This offer could not be applied.' });
        return;
      }
      throw err;
    }
  });

  // Customer review — only accepted against a completed order for this vendor.
  // Always lands as pending in the vendor dashboard.
  app.post('/api/public/vendors/:slug/reviews', async (req, res) => {
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'This restaurant is currently unavailable.' });
      return;
    }

    const body = req.body as {
      name?: string;
      rating?: number;
      message?: string;
      phone?: string;
      email?: string;
      orderId?: string;
    };
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim().slice(0, 80) : '';
    if (!orderId) {
      res.status(400).json({ error: 'Reviews can only be submitted for a completed order.' });
      return;
    }
    const order = await getOrderByIdGlobal(orderId);
    if (!order || order.vendorId !== vendor.id) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.status !== 'completed') {
      res.status(400).json({ error: 'Reviews are only accepted after the order is completed.' });
      return;
    }
    if (await findReviewByOrderId(vendor.id, order.id)) {
      res.status(409).json({ error: 'A review has already been submitted for this order.' });
      return;
    }

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const rating = Number(body.rating);
    const message = sanitizeReviewMessage(body.message, 1000);
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 30) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Please select a rating between 1 and 5 stars.' });
      return;
    }
    if (message.length < 4) {
      res.status(400).json({ error: 'Please write a short review (min 4 characters).' });
      return;
    }

    // Spam / duplicate guard: same identifier + same message within 15 minutes.
    // Bounded query — only reviews from the last 15 minutes are inspected.
    const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const existing = await listRecentReviews(vendor.id, cutoffIso, 100);
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const dup = existing.find(
      (r) =>
        norm(r.message) === norm(message) &&
        (norm(r.customerPhone) === norm(phone) || norm(r.customerEmail) === norm(email) || norm(r.customerName) === norm(name))
    );
    if (dup) {
      res.status(429).json({ error: 'A similar review was already submitted recently. Please try again later.' });
      return;
    }

    const now = new Date().toISOString();
    const review: Review = {
      id: `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      vendorId: vendor.id,
      orderId: order.id,
      customerName: name,
      customerPhone: phone || undefined,
      customerEmail: email || undefined,
      rating,
      message,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    await addReview(review);
    await broadcastReviewChange(review);
    res.status(201).json({ review: publicReviewPayload(review), status: 'pending' });
  });

  app.post('/api/public/orders/:orderId/rating', async (req, res) => {
    const order = await getOrderByIdGlobal(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    // Same ownership rule as GET /api/public/orders/:id — a different valid
    // customer session must not rate this order by id.
    if (order.customerSessionId) {
      const callerSession = await resolveCustomerSession(order.vendorId, req);
      if (callerSession && callerSession.id !== order.customerSessionId) {
        res.status(403).json({ error: 'This order belongs to a different customer session.' });
        return;
      }
    }
    if (order.status !== 'completed') {
      res.status(400).json({ error: 'Ratings are only accepted after the order is completed.' });
      return;
    }
    const body = req.body as { rating?: number; review?: string };
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Please select a rating between 1 and 5 stars.' });
      return;
    }
    const updated = await updateOrder(order.vendorId, order.id, (o) => ({
      ...o,
      rating,
      review: sanitizeReviewText(body.review),
      ratedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    if (!updated) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    // Mirror the rating into the Reviews & Feedback pipeline (pending approval)
    const reviewMessage = sanitizeReviewMessage(body.review, 1000);
    const existingReview = await findReviewByOrderId(order.vendorId, order.id);
    const nowIso = new Date().toISOString();
    if (existingReview) {
      await updateReview(existingReview.id, (r) => ({
        ...r,
        rating,
        message: reviewMessage || r.message,
        updatedAt: nowIso,
      }));
    } else {
      await addReview({
        id: `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        vendorId: order.vendorId,
        orderId: order.id,
        customerName: order.customerName || 'Customer',
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        rating,
        message: reviewMessage,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    const ratingVendor = await getVendorById(order.vendorId);
    invalidatePublicCache(ratingVendor?.slug);
    broadcastEvent(
      { type: 'review:updated', vendorId: order.vendorId, vendorSlug: ratingVendor?.slug, payload: { orderId: order.id } },
      [`vendor:${order.vendorId}`, `public:${ratingVendor?.slug || ''}`].filter(Boolean)
    );

    broadcastOrderUpdated(order.vendorId, updated);
    res.json({ order: publicOrderPayload(updated) });
  });

  app.post('/api/public/orders/:orderId/cancel', async (req, res) => {
    const order = await getOrderByIdGlobal(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    // Same ownership rule as GET /api/public/orders/:id — a different valid
    // customer session must not be able to cancel this order by id.
    if (order.customerSessionId) {
      const callerSession = await resolveCustomerSession(order.vendorId, req);
      if (callerSession && callerSession.id !== order.customerSessionId) {
        res.status(403).json({ error: 'This order belongs to a different customer session.' });
        return;
      }
    }
    if (order.status === 'cancelled' || order.status === 'completed') {
      res.status(400).json({ error: 'This order can no longer be cancelled.' });
      return;
    }
    if (order.status !== 'placed' && order.status !== 'preparing') {
      res.status(400).json({ error: 'This order is already being prepared and can no longer be cancelled online. Please contact the restaurant.' });
      return;
    }

    const body = req.body as { reason?: string; details?: string };
    const reason = sanitizeReviewText(body.reason)?.slice(0, 120);
    if (!reason) {
      res.status(400).json({ error: 'Please select a reason for cancelling your order.' });
      return;
    }
    const details = sanitizeReviewText(body.details);
    const cancelReason = details ? `${reason} — ${details}` : reason;

    const updated = await withTransaction(async () => {
      const u = await updateOrder(order.vendorId, order.id, (o) => ({
        ...o,
        status: 'cancelled',
        cancelledBy: 'customer',
        cancelReason,
        updatedAt: new Date().toISOString(),
      }));
      if (!u) return null;
      // Release offer redemption slots consumed by this order.
      await voidRedemptionsForOrder(u.id);
      return u;
    });
    if (!updated) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    // Free the table if this was a dine-in order
    if (updated.tableId) {
      const vendorOrders = await listOrders(order.vendorId);
      const stillOpen = vendorOrders.filter(
        (o) =>
          o.tableId === updated.tableId &&
          o.id !== updated.id &&
          o.status !== 'cancelled' &&
          o.paymentStatus !== 'paid'
      );
      const updatedTable = await updateTable(order.vendorId, updated.tableId, (t) => ({
        ...t,
        status: stillOpen.length > 0 ? 'occupied' : 'vacant',
        activeOrderIds: stillOpen.map((o) => o.id),
        activeSessionId: stillOpen.length > 0 ? t.activeSessionId : undefined,
      }));
      if (updatedTable) {
        broadcastEvent({ type: 'table:updated', vendorId: order.vendorId, payload: updatedTable }, [`vendor:${order.vendorId}`]);
      }
    }

    broadcastOrderUpdated(order.vendorId, updated);
    res.json({ order: publicOrderPayload(updated) });
  });

  app.get('/api/public/orders/:orderId', async (req, res) => {
    const order = await getOrderByIdGlobal(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    // Orders bound to a customer session stay readable through legacy
    // ?order= links, but a *different* valid customer session must never be
    // able to view them by id.
    if (order.customerSessionId) {
      const callerSession = await resolveCustomerSession(order.vendorId, req);
      if (callerSession && callerSession.id !== order.customerSessionId) {
        res.status(403).json({ error: 'This order belongs to a different customer session.' });
        return;
      }
    }
    const vendor = await getVendorById(order.vendorId);
    void trackFeatureUsage(order.vendorId, 'order_tracking', 'viewed');
    res.json({
      order: publicOrderPayload(order),
      vendor: vendor ? buildPublicVendorProfile(vendor) : null,
    });
  });

  // =========================================================================
  // SEO CRAWLER ENDPOINTS (robots.txt & dynamic sitemap.xml)
  // =========================================================================
  app.get('/robots.txt', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nAllow: /r/\nDisallow: /admin/\nDisallow: /vendor/\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', async (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const vendors = await listVendors();
    const urls = [
      { loc: `${baseUrl}/`, lastmod: new Date().toISOString() },
      ...vendors
        .filter((v) => v.status === 'active' && (v.settings.seo?.robotsIndex ?? true))
        .map((v) => ({
          loc: `${baseUrl}/r/${v.slug}`,
          lastmod: v.updatedAt || new Date().toISOString(),
        })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map(
        (u) =>
          `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>daily</changefreq>\n  </url>`
      )
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

}

async function startLocalServer(app: express.Express, server: http.Server): Promise<void> {
  await ensureStoreInitialized();

  // Local dev fallback: same persistent job processor as the Vercel Cron
  // endpoint — the Mongo lock makes overlap with cron invocations safe.
  const sweep = setInterval(() => {
    void runSaasScheduledJobs('local-timer').catch((err) =>
      console.error('SaaS scheduled jobs failed:', (err as Error).message)
    );
  }, 60 * 60 * 1000);
  sweep.unref?.();

  // =========================================================================
  // VITE DEV / PRODUCTION STATIC HOSTING
  // =========================================================================
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '365d',
        immutable: true,
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // Serve local dish/hero images with browser cache in dev so pages don't re-fetch 5MB on every route
    app.use(
      '/src/assets/images',
      express.static(path.resolve(process.cwd(), 'src/assets/images'), {
        maxAge: '7d',
      })
    );
    app.use(
      '/assets',
      express.static(path.resolve(process.cwd(), 'public/assets'), {
        maxAge: '7d',
      })
    );
    // dotenv/config loads .env into process.env, and Vite gives process.env
    // VITE_* vars precedence over .env.local — which would silently point the
    // dev client at the production API. Strip it so .env.local wins.
    delete process.env.VITE_API_URL;
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TableCraft server listening on http://localhost:${PORT}`);
  });
}

export const app = express();
configureApp(app);

const server = http.createServer(app);
// WebSocket transport is only available on the persistent local/Node server;
// on Vercel the client uses the GET /api/realtime/events polling fallback.
if (!process.env.VERCEL) {
  attachWebSocketServer(server);
}

export default server;

// Express 4 does not forward async route errors; without this handler a single
// failed request would crash the whole process.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

if (!process.env.VERCEL) {
  startLocalServer(app, server).catch((err) => {
    console.error('Failed to start TableCraft server:', err);
    process.exit(1);
  });
}
