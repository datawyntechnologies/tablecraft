import 'dotenv/config';
import compression from 'compression';
import express from 'express';
import http from 'http';
import path from 'path';
import QRCode from 'qrcode';
import {
  hashPassword,
  requireAuth,
  requireSuperAdmin,
  requireVendor,
  requireVendorPermission,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type AuthedRequest,
} from './server/auth.js';
import { dispatchVendorNotification } from './server/notifications.js';
import {
  computeVendorOrderDraft,
  createGatewayIntent,
  finalizePublicOrder,
  getPublicPaymentCapabilities,
  recordBillSettlementPayments,
  verifyAndFinalizeGatewayPayment,
  type PublicOrderRequestBody,
  type VerifyGatewayPayload,
} from './server/payments.js';
import { attachWebSocketServer, broadcastEvent, fetchEventsSince } from './server/realtime.js';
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
  deleteBill,
  deleteCustomer,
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
  getOrderById,
  getOrderByIdGlobal,
  getPlatformAnalytics,
  getPlatformSettings,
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
  listNotificationTemplates,
  listOrders,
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
import type {
  AuthSessionUser,
  Bill,
  Campaign,
  DietaryType,
  DiningTable,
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
  PublicVendorProfile,
  Review,
  ReviewStatus,
  SeoConfig,
  SidebarModuleKey,
  SpecialOffer,
  Vendor,
  VendorPermissions,
  VendorRole,
  VendorUser,
} from './src/shared/types.js';

const PORT = Number(process.env.PORT) || 3000;

function isSafeImageUrl(url: string | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (trimmed === '') return true;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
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

function isSafeHexColor(value: string | undefined): boolean {
  if (value === undefined) return true;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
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
  };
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
  addOrigin('https://tablecart.datawyntechnologies.com');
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
  storeInitPromise ??= initStore();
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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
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

  app.post('/api/auth/vendor/login', async (req, res) => {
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

  app.get('/api/admin/vendors', requireSuperAdmin, async (_req, res) => {
    const vendors = await listVendors();
    res.json({ vendors });
  });

  app.post('/api/admin/vendors', requireSuperAdmin, async (req, res) => {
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
  // VENDOR PORTAL ROUTES (Strictly scoped by req.authUser.vendorId & module)
  // =========================================================================
  app.get('/api/vendor/bootstrap', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await getVendorById(vendorId))!;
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

    const [tables, menuItems, orders, bills, customers, templates, logs, campaigns] = await Promise.all([
      can('tables_qr', 'view') || can('pos', 'view') || can('orders', 'view') ? listTables(vendorId) : Promise.resolve([]),
      can('menu', 'view') ? listMenuItems(vendorId) : Promise.resolve([]),
      can('orders', 'view') ? listOrders(vendorId, ordersLimit, ordersBefore) : Promise.resolve([]),
      can('pos', 'view') ? listBills(vendorId, billsLimit, billsBefore) : Promise.resolve([]),
      can('crm', 'view') ? listCustomers(vendorId) : Promise.resolve([]),
      can('offers', 'view') ? listNotificationTemplates(vendorId) : Promise.resolve([]),
      can('offers', 'view') ? listNotificationLogs(vendorId, logsLimit, logsFrom, logsTo) : Promise.resolve([]),
      can('offers', 'view') ? listCampaigns(vendorId) : Promise.resolve([]),
    ]);

    res.json({
      vendor: sanitizeVendor(vendor),
      tables,
      menuItems,
      orders,
      bills,
      customers,
      templates,
      logs,
      campaigns,
    });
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

    broadcastEvent(
      { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
      ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
    );
    res.json({ vendor: updated });
  });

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

    broadcastEvent(
      { type: 'vendor:updated', vendorId: updated.id, vendorSlug: updated.slug, payload: updated },
      ['admin', `vendor:${updated.id}`, `public:${updated.slug}`]
    );
    res.json({ vendor: updated });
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
    const vendor = await getVendorById(vendorId);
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
    res.status(201).json({ categories: nextCats, vendor: updated });
  });

  app.delete('/api/vendor/categories/:name', requireVendorPermission('categories', 'delete', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const targetName = decodeURIComponent(req.params.name || '').trim();
    if (!targetName) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const vendor = await getVendorById(vendorId);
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
    res.json({ deleted: true, categories: nextCats, vendor: updated });
  });

  // --- Menu Management ---
  app.get('/api/vendor/menu', requireVendorPermission('menu', 'view', 'menu'), async (req: AuthedRequest, res) => {
    const items = await listMenuItems(req.authUser!.vendorId!);
    res.json({ menuItems: items });
  });

  app.post('/api/vendor/menu', requireVendorPermission('menu', 'create', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as Partial<MenuItem>;
    if (!body.name?.trim() || !body.category?.trim() || typeof body.price !== 'number') {
      res.status(400).json({ error: 'Dish name, category, and numeric price are required.' });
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
      price: Math.max(0, Number(body.price)),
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
    };
    await addMenuItem(item);
    let vendor = (await getVendorById(vendorId))!;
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
    res.status(201).json({ item });
  });

  app.patch('/api/vendor/menu/:itemId', requireVendorPermission('menu', 'edit', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const body = req.body as Partial<MenuItem>;
    if (!isSafeImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    const updated = await updateMenuItem(vendorId, req.params.itemId, (m) => ({
      ...m,
      name: body.name?.trim() || m.name,
      description: body.description !== undefined ? body.description.trim() : m.description,
      category: body.category?.trim() || m.category,
      price: typeof body.price === 'number' ? Math.max(0, body.price) : m.price,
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
    }));
    if (!updated) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    let vendor = (await getVendorById(vendorId))!;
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
    res.json({ item: updated });
  });

  app.delete('/api/vendor/menu/:itemId', requireVendorPermission('menu', 'delete', 'menu'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const ok = await deleteMenuItem(vendorId, req.params.itemId);
    if (!ok) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    const vendor = (await getVendorById(vendorId))!;
    broadcastEvent(
      { type: 'menu:updated', vendorId, vendorSlug: vendor.slug, payload: { action: 'deleted', itemId: req.params.itemId } },
      [`vendor:${vendorId}`, `public:${vendor.slug}`]
    );
    res.json({ deleted: true });
  });

  // --- Tables & QR Codes ---
  app.post('/api/vendor/tables', requireVendorPermission('tables_qr', 'create', 'qr_tables'), async (req: AuthedRequest, res) => {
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

    const vendor = (await getVendorById(vendorId))!;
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

    broadcastEvent(
      { type: 'order:updated', vendorId, orderId: updated.id, payload: updated },
      [`vendor:${vendorId}`, `order:${updated.id}`]
    );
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
    res.json({ deleted: true });
  });

  // --- POS Billing & Walk-In / Merged Table Settlement ---
  app.post('/api/vendor/pos/orders', requireVendorPermission('pos', 'create', 'pos_billing'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await getVendorById(vendorId))!;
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
    const resolvedItems: OrderItem[] = [];
    for (const line of body.items) {
      const dish = menu.find((m) => m.id === line.menuItemId);
      if (!dish) continue;
      const qty = Math.max(1, Number(line.qty) || 1);
      const mods = (line.modifierIds || [])
        .map((mid) => dish.modifiers.find((m) => m.id === mid))
        .filter((m): m is NonNullable<typeof m> => Boolean(m))
        .map((m) => ({ name: m.name, price: m.price }));
      const unitWithMods = dish.price + mods.reduce((s, m) => s + m.price, 0);
      resolvedItems.push({
        menuItemId: dish.id,
        name: dish.name,
        qty,
        unitPrice: dish.price,
        modifiers: mods,
        lineTotal: Number((unitWithMods * qty).toFixed(2)),
        notes: line.notes?.trim() || undefined,
      });
    }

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

      await addOrder(order);

      let updatedTable: DiningTable | null = null;
      if (table && !settle) {
        updatedTable = await updateTable(vendorId, table.id, (t) => ({
          ...t,
          status: 'occupied',
          activeOrderIds: [...t.activeOrderIds, order.id],
        }));
      }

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

    res.status(201).json({ order, bill: createdBill });
  });

  app.post('/api/vendor/pos/settle', requireVendorPermission('pos', 'edit', 'pos_billing'), async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await getVendorById(vendorId))!;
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
        }));
      }

      return { bill, updatedOrders, updatedTable };
    });

    // ---- Post-commit: realtime events ----
    for (const updatedOrder of updatedOrders) {
      broadcastEvent(
        { type: 'order:updated', vendorId, orderId: updatedOrder.id, payload: updatedOrder },
        [`vendor:${vendorId}`, `order:${updatedOrder.id}`]
      );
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
        }));
        if (updatedTable) updatedTables.push(updatedTable);
      }

      return { deletedBillIds, revertedOrders, updatedTables };
    });

    // ---- Post-commit: realtime events ----
    for (const updated of revertedOrders) {
      broadcastEvent(
        { type: 'order:updated', vendorId, orderId: updated.id, payload: updated },
        [`vendor:${vendorId}`, `order:${updated.id}`]
      );
    }
    for (const updatedTable of updatedTables) {
      broadcastEvent({ type: 'table:updated', vendorId, payload: updatedTable }, [`vendor:${vendorId}`]);
    }

    broadcastEvent(
      { type: 'bill:deleted', vendorId, payload: { billIds: deletedBillIds } },
      [`vendor:${vendorId}`]
    );
    res.json({ deleted: deletedBillIds.length, revertedOrders: revertedOrders.length });
  });

  // --- CRM & Campaigns ---
  app.get('/api/vendor/customers', requireVendorPermission('crm', 'view', 'crm'), async (req: AuthedRequest, res) => {
    const customers = await listCustomers(req.authUser!.vendorId!);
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
    res.json({ deleted: true });
  });

  app.post('/api/vendor/campaigns', requireVendor, async (req: AuthedRequest, res) => {
    const vendorId = req.authUser!.vendorId!;
    const vendor = (await getVendorById(vendorId))!;
    // Allow trigger from either Campaigns module or CRM 1-click promo
    if (!vendor.entitlements.sidebarModules.campaigns && !vendor.entitlements.sidebarModules.crm) {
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
      channel === 'whatsapp' ? vendor.entitlements.whatsappAlerts : vendor.entitlements.emailAlerts;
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
    const vendor = (await getVendorById(vendorId))!;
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

  app.post('/api/vendor/users', requireVendorPermission('users', 'create', 'users'), async (req: AuthedRequest, res) => {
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
    res.json({ deleted: true });
  });

  // =========================================================================
  // REALTIME FALLBACK (WebSocket replacement for serverless deployments)
  // =========================================================================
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
    const cached = getPublicCache(req.params.slug);
    if (cached) {
      res.type('application/json').send(cached);
      return;
    }
    const vendor = await getVendorBySlug(req.params.slug);
    if (!vendor) {
      res.status(404).json({ error: 'Restaurant storefront not found.' });
      return;
    }
    const [menuItems, tables, allReviews] = await Promise.all([
      listMenuItems(vendor.id),
      listTables(vendor.id),
      listReviews(vendor.id),
    ]);
    const publishedReviews = allReviews.filter((r) => r.status === 'published');
    const ratingSum = publishedReviews.reduce((s, r) => s + r.rating, 0);
    const payload = {
      vendor: buildPublicVendorProfile(vendor),
      menuItems,
      tables: tables.map((t) => ({ id: t.id, number: t.number, label: t.label, zone: t.zone })),
      reviews: publishedReviews.slice(0, 50).map(publicReviewPayload),
      reviewSummary: {
        average: publishedReviews.length ? Number((ratingSum / publishedReviews.length).toFixed(1)) : 0,
        count: publishedReviews.length,
      },
    };
    const json = setPublicCache(req.params.slug, payload);
    res.type('application/json').send(json);
  });

  app.get('/api/public/payment-config', (_req, res) => {
    res.json(getPublicPaymentCapabilities());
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
    const { draft, error, status } = await computeVendorOrderDraft(vendor, body);
    if (!draft) {
      res.status(status || 400).json({ error: error || 'Invalid order details.' });
      return;
    }
    if (draft.paymentMethod !== 'upi' && draft.paymentMethod !== 'card') {
      res.status(400).json({ error: 'Cash orders do not require an online payment gateway session.' });
      return;
    }

    try {
      const intent = await createGatewayIntent(vendor, draft);
      res.status(201).json(intent);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message || 'Could not initialize payment gateway.' });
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
      res.status(201).json({ order: result.order, bill: result.bill });
    } catch (err) {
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
    const { draft, error, status } = await computeVendorOrderDraft(vendor, body);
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

    const { order, bill } = await finalizePublicOrder({
      vendor,
      draft,
      paymentStatus: 'unpaid',
      paymentGateway: 'cash',
    });

    res.status(201).json({ order, bill });
  });

  // Direct customer feedback (no order required) — always lands as pending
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
    };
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

    // Spam / duplicate guard: same identifier + same message within 15 minutes
    const existing = await listReviews(vendor.id);
    const cutoff = Date.now() - 15 * 60 * 1000;
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const dup = existing.find(
      (r) =>
        Date.parse(r.createdAt) >= cutoff &&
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

    broadcastEvent(
      { type: 'order:updated', vendorId: order.vendorId, orderId: order.id, payload: updated },
      [`vendor:${order.vendorId}`, `order:${order.id}`]
    );
    res.json({ order: updated });
  });

  app.post('/api/public/orders/:orderId/cancel', async (req, res) => {
    const order = await getOrderByIdGlobal(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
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

    const updated = await updateOrder(order.vendorId, order.id, (o) => ({
      ...o,
      status: 'cancelled',
      cancelledBy: 'customer',
      cancelReason,
      updatedAt: new Date().toISOString(),
    }));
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
      }));
      if (updatedTable) {
        broadcastEvent({ type: 'table:updated', vendorId: order.vendorId, payload: updatedTable }, [`vendor:${order.vendorId}`]);
      }
    }

    broadcastEvent(
      { type: 'order:updated', vendorId: order.vendorId, orderId: order.id, payload: updated },
      [`vendor:${order.vendorId}`, `order:${order.id}`]
    );
    res.json({ order: updated });
  });

  app.get('/api/public/orders/:orderId', async (req, res) => {
    const order = await getOrderByIdGlobal(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const vendor = await getVendorById(order.vendorId);
    res.json({
      order,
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

if (!process.env.VERCEL) {
  startLocalServer(app, server).catch((err) => {
    console.error('Failed to start TableCraft server:', err);
    process.exit(1);
  });
}
