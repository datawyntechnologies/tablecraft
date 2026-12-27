import crypto from 'crypto';
import mongoose from 'mongoose';
import type {
  Bill,
  Campaign,
  Customer,
  DiningTable,
  MenuItem,
  LoginBrandingContent,
  NotificationLog,
  NotificationTemplate,
  Order,
  PlatformSettings,
  Review,
  SuperAdminAccount,
  Vendor,
  VendorPermissions,
  VendorRole,
  VendorUser,
} from '../src/shared/types.js';
import {
  defaultPlatformSettings,
  defaultVendorRoles,
} from './seed.js';
import {
  AuditLogModel,
  BillModel,
  CampaignModel,
  CounterModel,
  CustomerModel,
  CustomerSessionModel,
  LoginBrandingDraftModel,
  MenuCategoryModel,
  MenuItemModel,
  NotificationLogModel,
  NotificationTemplateModel,
  OfferRedemptionModel,
  OfferUsageCounterModel,
  OrderModel,
  PaymentIntentModel,
  PaymentModel,
  PlatformSettingsModel,
  RealtimeEventModel,
  ReviewModel,
  RoleModel,
  TableModel,
  UserModel,
  VendorModel,
} from './models.js';
import { ambientSession, withTransaction } from './tx.js';

// =========================================================================
// ID MAPPING HELPERS
// Domain objects use `id`; Mongo docs use `_id`. These helpers translate at
// the boundary so every exported function keeps the original signatures and
// return shapes (no `_id` leaks into API responses).
// =========================================================================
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

/** Recursively drop `undefined` so fields stay absent instead of becoming null. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripUndefined) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

/** Strip `id`/`_id` and return a replacement doc keyed by `_id`. */
function doc<T extends { id?: string }>(obj: T): AnyDoc {
  const { id, _id, ...rest } = obj as AnyDoc;
  const docId = (id ?? _id) as string | undefined;
  return stripUndefined(docId ? { ...rest, _id: docId } : rest);
}

// =========================================================================
// CONNECTION & SESSION HELPERS
// =========================================================================
let mongoConnected = false;

export async function initStore(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI?.trim();
  if (!mongoUri) {
    console.warn('MONGODB_URI is not set — database-backed features unavailable.');
    return;
  }
  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 });
    mongoConnected = true;
    // Ensure indexes exist (idempotent; safe on every boot).
    await Promise.all([
      VendorModel.init(),
      UserModel.init(),
      RoleModel.init(),
      TableModel.init(),
      MenuCategoryModel.init(),
      MenuItemModel.init(),
      OrderModel.init(),
      BillModel.init(),
      PaymentModel.init(),
      PaymentIntentModel.init(),
      CustomerModel.init(),
      ReviewModel.init(),
      CampaignModel.init(),
      NotificationTemplateModel.init(),
      NotificationLogModel.init(),
      AuditLogModel.init(),
      RealtimeEventModel.init(),
      OfferRedemptionModel.init(),
      OfferUsageCounterModel.init(),
      LoginBrandingDraftModel.init(),
      CustomerSessionModel.init(),
    ]);
  } catch (err) {
    mongoConnected = false;
    console.error('MongoDB connection failed:', (err as Error).message);
  }
}

export function isMongoConnected(): boolean {
  return mongoConnected;
}

/** Kept for API compatibility — rev-polling is obsolete in the collection model. */
export async function syncStoreIfStale(): Promise<void> {
  /* no-op: every read now hits Mongo directly */
}

export async function persistState(): Promise<void> {
  /* no-op: writes are persisted synchronously per operation */
}

export function schedulePersist(): void {
  /* no-op */
}

function sess() {
  return { session: ambientSession(), lean: true } as const;
}

function credKeys(username?: string, email?: string) {
  return {
    usernameKey: username?.trim().toLowerCase() || undefined,
    emailKey: email?.trim().toLowerCase() || undefined,
  };
}

async function nextOrd(model: mongoose.Model<unknown>, filter: Record<string, unknown>): Promise<number> {
  const last = (await (model as mongoose.Model<{ ord?: number }>)
    .findOne(filter)
    .sort({ ord: -1 })
    .select('ord')
    .lean()) as { ord?: number } | null;
  return (last?.ord ?? -1) + 1;
}

async function prependOrd(model: mongoose.Model<unknown>, filter: Record<string, unknown>): Promise<number> {
  const first = (await (model as mongoose.Model<{ ord?: number }>)
    .findOne(filter)
    .sort({ ord: 1 })
    .select('ord')
    .lean()) as { ord?: number } | null;
  return (first?.ord ?? 0) - 1;
}

// =========================================================================
// DISPOSABLE READ-THROUGH CACHES (never authoritative; TTL-bounded)
// =========================================================================
const PUBLIC_CACHE_TTL_MS = 4000; // matches HTTP max-age=5 + margin
const publicStorefrontCache = new Map<string, { json: string; at: number }>();
let publicVendorsListJsonCache: { json: string; at: number } | null = null;
let publicPlatformJsonCache: { json: string; at: number } | null = null;
let analyticsCache: { computedAt: number; payload: unknown } | null = null;

function cacheFresh(at: number): boolean {
  return Date.now() - at < PUBLIC_CACHE_TTL_MS;
}

export function invalidatePublicCache(slug?: string): void {
  publicVendorsListJsonCache = null;
  publicPlatformJsonCache = null;
  analyticsCache = null;
  if (slug) {
    publicStorefrontCache.delete(slug.toLowerCase());
  } else {
    publicStorefrontCache.clear();
  }
}

export function getPublicCache(slug: string): string | undefined {
  const e = publicStorefrontCache.get(slug.toLowerCase());
  if (!e || !cacheFresh(e.at)) {
    if (e) publicStorefrontCache.delete(slug.toLowerCase());
    return undefined;
  }
  return e.json;
}

export function setPublicCache(slug: string, payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicStorefrontCache.set(slug.toLowerCase(), { json, at: Date.now() });
  return json;
}

export function getPublicVendorsListJsonCache(): string | null {
  return publicVendorsListJsonCache && cacheFresh(publicVendorsListJsonCache.at)
    ? publicVendorsListJsonCache.json
    : null;
}

export function setPublicVendorsListJsonCache(payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicVendorsListJsonCache = { json, at: Date.now() };
  return json;
}

export function getPublicPlatformJsonCache(): string | null {
  return publicPlatformJsonCache && cacheFresh(publicPlatformJsonCache.at)
    ? publicPlatformJsonCache.json
    : null;
}

export function setPublicPlatformJsonCache(payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicPlatformJsonCache = { json, at: Date.now() };
  return json;
}

// =========================================================================
// PLATFORM SETTINGS
// =========================================================================
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const d = await PlatformSettingsModel.findOne({ key: 'primary' }).lean();
  const settings = (d as { settings?: PlatformSettings } | null)?.settings;
  return settings || defaultPlatformSettings();
}

export async function updatePlatformSettings(
  updates: Partial<PlatformSettings>
): Promise<PlatformSettings> {
  const current = await getPlatformSettings();
  const def = defaultPlatformSettings();
  const next: PlatformSettings = {
    ...current,
    ...updates,
    socialLinks: { ...current.socialLinks, ...(updates.socialLinks || {}) },
    seo: { ...(current.seo || def.seo!), ...(updates.seo || {}) },
    specialOffers: updates.specialOffers !== undefined ? updates.specialOffers : current.specialOffers,
    offerPopup: updates.offerPopup
      ? { ...(current.offerPopup || def.offerPopup!), ...updates.offerPopup }
      : current.offerPopup,
    saas: updates.saas
      ? ({
          ...current.saas,
          ...updates.saas,
          pricing: { ...(current.saas?.pricing || {}), ...(updates.saas.pricing || {}) },
          landing: {
            ...current.saas?.landing,
            ...updates.saas.landing,
            demoCtaPlacements: {
              ...current.saas?.landing?.demoCtaPlacements,
              ...updates.saas.landing?.demoCtaPlacements,
            },
          },
        } as NonNullable<PlatformSettings['saas']>)
      : current.saas,
    updatedAt: new Date().toISOString(),
  };
  await PlatformSettingsModel.findOneAndUpdate(
    { key: 'primary' },
    { $set: { settings: next } },
    { upsert: true, session: ambientSession() }
  );
  invalidatePublicCache();
  return next;
}

// =========================================================================
// LOGIN BRANDING DRAFTS
// Drafts live in a dedicated collection — never inside public settings
// payloads — so unpublished branding cannot leak to storefronts or WS rooms.
// =========================================================================
export type LoginBrandingScope = 'platform' | `vendor:${string}`;

export async function getLoginBrandingDraft(scope: LoginBrandingScope) {
  const d = await LoginBrandingDraftModel.findOne({ key: scope }).lean();
  return (
    (d as { draft?: unknown; updatedAt?: string; scope?: string; vendorId?: string } | null) ?? null
  );
}

export async function saveLoginBrandingDraft(
  scope: LoginBrandingScope,
  scopeKind: 'platform' | 'vendor',
  vendorId: string | undefined,
  draft: unknown
): Promise<void> {
  await LoginBrandingDraftModel.findOneAndUpdate(
    { key: scope },
    {
      $set: {
        key: scope,
        scope: scopeKind,
        vendorId: vendorId || null,
        draft,
        updatedAt: new Date().toISOString(),
      },
    },
    { upsert: true }
  );
}

export async function deleteLoginBrandingDraft(scope: LoginBrandingScope): Promise<void> {
  await LoginBrandingDraftModel.deleteOne({ key: scope });
}

// =========================================================================
// AUTH & VENDORS
// =========================================================================
async function findUserByCredential(identifier: string, scope: 'platform' | 'vendor', roles?: string[]) {
  const key = identifier.trim().toLowerCase();
  if (!key) return null;
  const filter: Record<string, unknown> = { scope };
  if (roles) filter.role = { $in: roles };
  return UserModel.findOne({
    ...filter,
    $or: [{ usernameKey: key }, { emailKey: key }],
  }).lean();
}

export async function findSuperAdminByCredential(identifier: string): Promise<SuperAdminAccount | undefined> {
  const u = (await findUserByCredential(identifier, 'platform', ['super_admin'])) as AnyDoc | null;
  if (!u) return undefined;
  return dom<SuperAdminAccount>(u);
}

export async function findVendorByCredential(identifier: string): Promise<Vendor | undefined> {
  const u = (await findUserByCredential(identifier, 'vendor', ['vendor_owner'])) as AnyDoc | null;
  if (!u?.vendorId) return undefined;
  return getVendorById(u.vendorId as string);
}

/** Canonical owner credential record (users collection) for password verification. */
export async function findVendorOwnerCredential(
  identifier: string
): Promise<{ vendorId: string; passwordHash: string; active: boolean; name?: string } | null> {
  const u = (await findUserByCredential(identifier, 'vendor', ['vendor_owner'])) as AnyDoc | null;
  if (!u?.vendorId || !u.passwordHash) return null;
  return {
    vendorId: u.vendorId as string,
    passwordHash: u.passwordHash as string,
    active: u.active !== false,
    name: u.name as string | undefined,
  };
}

interface UserDoc {
  _id: string;
  scope: string;
  vendorId?: string;
  role: string;
  roleId?: string;
  name: string;
  username?: string;
  email?: string;
  passwordHash: string;
  active: boolean;
  ord?: number;
  createdAt?: string;
  updatedAt?: string;
}

function userToVendorUser(u: UserDoc): VendorUser {
  return {
    id: u._id,
    vendorId: u.vendorId || '',
    name: u.name,
    username: u.username || '',
    email: u.email,
    passwordHash: u.passwordHash,
    roleId: u.roleId || '',
    active: u.active !== false,
    createdAt: u.createdAt || new Date().toISOString(),
    updatedAt: u.updatedAt || new Date().toISOString(),
  };
}

export async function findVendorUserByCredential(identifier: string): Promise<VendorUser | undefined> {
  const u = (await findUserByCredential(identifier, 'vendor', ['staff'])) as unknown as UserDoc | null;
  if (!u) return undefined;
  return userToVendorUser(u);
}

export async function listVendors(): Promise<Vendor[]> {
  const docs = await VendorModel.find({}).sort({ createdAt: -1, _id: 1 }).lean();
  return domMany<Vendor>(docs as AnyDoc[]).map(sanitizeVendor);
}

export async function getVendorById(vendorId: string): Promise<Vendor | undefined> {
  const d = await VendorModel.findById(vendorId).lean();
  return dom<Vendor>(d as AnyDoc);
}

export async function getVendorBySlug(slug: string): Promise<Vendor | undefined> {
  const clean = slug.trim().toLowerCase();
  const d = await VendorModel.findOne({ slug: clean }).lean();
  return dom<Vendor>(d as AnyDoc);
}

export async function addVendor(
  vendor: Vendor,
  initialTables: DiningTable[],
  initialTemplates: NotificationTemplate[]
): Promise<Vendor> {
  const { passwordHash, ...vendorFields } = vendor as Vendor & { passwordHash?: string };
  const now = new Date().toISOString();

  await withTransaction(async () => {
    await VendorModel.insertMany([doc(vendorFields)], { session: ambientSession() });

    // Canonical owner credential record (users collection).
    await UserModel.insertMany([stripUndefined({
      _id: `usr-${vendor.id}`,
      scope: 'vendor',
      vendorId: vendor.id,
      role: 'vendor_owner',
      name: vendor.settings.restaurantName,
      username: vendor.loginUsername,
      ...credKeys(vendor.loginUsername, vendor.loginEmail),
      email: vendor.loginEmail,
      passwordHash: passwordHash || '',
      active: true,
      ord: 0,
      createdAt: now,
      updatedAt: now,
    })], { session: ambientSession() });

    if (initialTables.length) {
      await TableModel.insertMany(initialTables.map((t, i) => ({ ...doc(t), ord: i })), { session: ambientSession() });
    }
    if (initialTemplates.length) {
      await NotificationTemplateModel.insertMany(initialTemplates.map((t) => doc(t)), { session: ambientSession() });
    }
  });

  invalidatePublicCache(vendor.slug);
  return sanitizeVendor(vendor);
}

export async function updateVendor(vendorId: string, updater: (v: Vendor) => Vendor): Promise<Vendor | null> {
  const existing = await VendorModel.findById(vendorId).lean();
  if (!existing) return null;
  const prev = dom<Vendor>(existing as AnyDoc)!;

  const next = updater({ ...prev });
  const { passwordHash: nextPasswordHash, ...vendorFields } = next as Vendor & {
    passwordHash?: string;
  };
  const prevPasswordHash = (prev as { passwordHash?: string }).passwordHash;
  const session = ambientSession();

  // Mirror credential changes onto the canonical owner user record.
  const ownerFilter = { scope: 'vendor', vendorId, role: 'vendor_owner' };
  const ownerExists = await UserModel.exists(ownerFilter).session(session ?? null);
  if (ownerExists) {
    const userUpdate: Record<string, unknown> = {};
    if (next.loginUsername !== prev.loginUsername) {
      userUpdate.username = next.loginUsername;
      userUpdate.usernameKey = next.loginUsername?.trim().toLowerCase();
    }
    if (next.loginEmail !== prev.loginEmail) {
      userUpdate.email = next.loginEmail;
      userUpdate.emailKey = next.loginEmail?.trim().toLowerCase();
    }
    if (nextPasswordHash && nextPasswordHash !== prevPasswordHash) {
      userUpdate.passwordHash = nextPasswordHash;
    }
    userUpdate.updatedAt = next.updatedAt || new Date().toISOString();
    const meaningful = Object.keys(userUpdate).some((k) => k !== 'updatedAt');
    if (meaningful) {
      await UserModel.updateOne(ownerFilter, { $set: userUpdate }, { session });
    }
  }

  await VendorModel.replaceOne({ _id: vendorId }, doc(vendorFields), { session });

  invalidatePublicCache(prev.slug);
  invalidatePublicCache(next.slug);
  return sanitizeVendor(next);
}

export async function deleteVendor(vendorId: string): Promise<Vendor | null> {
  const existing = await VendorModel.findById(vendorId).lean();
  if (!existing) return null;
  const removed = dom<Vendor>(existing as AnyDoc)!;

  await withTransaction(async () => {
    const session = ambientSession();
    const scoped = { vendorId };
    await Promise.all([
      VendorModel.deleteOne({ _id: vendorId }, { session }),
      UserModel.deleteMany({ ...scoped, scope: 'vendor' }, { session }),
      RoleModel.deleteMany(scoped, { session }),
      TableModel.deleteMany(scoped, { session }),
      MenuCategoryModel.deleteMany(scoped, { session }),
      MenuItemModel.deleteMany(scoped, { session }),
      OrderModel.deleteMany(scoped, { session }),
      BillModel.deleteMany(scoped, { session }),
      PaymentModel.deleteMany(scoped, { session }),
      PaymentIntentModel.deleteMany(scoped, { session }),
      CustomerModel.deleteMany(scoped, { session }),
      ReviewModel.deleteMany(scoped, { session }),
      CampaignModel.deleteMany(scoped, { session }),
      NotificationTemplateModel.deleteMany(scoped, { session }),
      NotificationLogModel.deleteMany(scoped, { session }),
      AuditLogModel.deleteMany(scoped, { session }),
      CounterModel.deleteMany(scoped, { session }),
    ]);
  });

  invalidatePublicCache();
  return removed;
}

// =========================================================================
// TABLES
// =========================================================================
export async function listTables(vendorId: string): Promise<DiningTable[]> {
  const docs = await TableModel.find({ vendorId }).sort({ ord: 1, _id: 1 }).lean();
  return domMany<DiningTable>(docs as AnyDoc[]);
}

export async function getTableById(vendorId: string, tableId: string): Promise<DiningTable | undefined> {
  const d = await TableModel.findOne({ _id: tableId, vendorId }).lean();
  return dom<DiningTable>(d as AnyDoc);
}

export async function getTableByNumber(vendorId: string, tableNumber: string): Promise<DiningTable | undefined> {
  const trimmed = tableNumber.trim();
  const d = await TableModel.findOne({
    vendorId,
    $or: [{ number: new RegExp(`^${escapeRegex(trimmed)}$`, 'i') }, { _id: trimmed }],
  }).lean();
  return dom<DiningTable>(d as AnyDoc);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function addTable(table: DiningTable): Promise<DiningTable> {
  const ord = await nextOrd(TableModel, { vendorId: table.vendorId });
  await TableModel.insertMany([{ ...doc(table), ord }], { session: ambientSession() });
  const v = await getVendorById(table.vendorId);
  if (v) invalidatePublicCache(v.slug);
  return table;
}

export async function updateTable(
  vendorId: string,
  tableId: string,
  updater: (t: DiningTable) => DiningTable
): Promise<DiningTable | null> {
  const existing = await TableModel.findOne({ _id: tableId, vendorId }).lean();
  if (!existing) return null;
  const next = updater(dom<DiningTable>(existing as AnyDoc)!);
  await TableModel.replaceOne({ _id: tableId }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteTable(vendorId: string, tableId: string): Promise<boolean> {
  const res = await TableModel.deleteOne({ _id: tableId, vendorId }, { session: ambientSession() });
  if (!res.deletedCount) return false;
  const v = await getVendorById(vendorId);
  if (v) invalidatePublicCache(v.slug);
  return true;
}

function mintDiningSessionId(): string {
  return `dsess-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Attach a dine-in order to its table and resolve the table's active dining
 * session. The session claim is atomic: the first concurrent order mints
 * `activeSessionId` via a conditional findOneAndUpdate; concurrent losers
 * fail the filter, re-read the winner's id, and join the same session — so
 * simultaneous orders at a vacant table can never split into two sessions.
 * `{activeSessionId: null}` matches both missing and null fields.
 */
export async function attachOrderToTableSession(
  vendorId: string,
  tableId: string,
  orderId: string
): Promise<{ table: DiningTable | null; diningSessionId?: string }> {
  const session = ambientSession();
  const newSessionId = mintDiningSessionId();

  const claimed = (await TableModel.findOneAndUpdate(
    { _id: tableId, vendorId, activeSessionId: null },
    {
      $set: { status: 'occupied', activeSessionId: newSessionId },
      $addToSet: { activeOrderIds: orderId },
    },
    { new: true, session, lean: true }
  ).lean()) as AnyDoc | null;
  if (claimed) {
    return { table: dom<DiningTable>(claimed)!, diningSessionId: newSessionId };
  }

  // Session already exists (or table doc missing — handled below).
  const updated = (await TableModel.findOneAndUpdate(
    { _id: tableId, vendorId },
    { $set: { status: 'occupied' }, $addToSet: { activeOrderIds: orderId } },
    { new: true, session, lean: true }
  ).lean()) as AnyDoc | null;
  if (!updated) return { table: null };

  let sid = updated.activeSessionId as string | undefined;
  if (!sid) {
    // Pathological: field still absent (legacy doc raced). Claim once more.
    const sid2 = mintDiningSessionId();
    const reclaim = (await TableModel.findOneAndUpdate(
      { _id: tableId, vendorId, activeSessionId: null },
      { $set: { activeSessionId: sid2 } },
      { new: true, session, lean: true }
    ).lean()) as AnyDoc | null;
    sid = reclaim ? sid2 : undefined;
    if (!sid) {
      const fresh = (await TableModel.findOne({ _id: tableId, vendorId }, null, {
        session,
        lean: true,
      }).lean()) as AnyDoc | null;
      sid = fresh?.activeSessionId as string | undefined;
    }
  }
  updated.activeSessionId = sid;
  return { table: dom<DiningTable>(updated)!, diningSessionId: sid };
}

// =========================================================================
// MENU ITEMS
// =========================================================================
export async function listMenuItems(vendorId: string): Promise<MenuItem[]> {
  const docs = await MenuItemModel.find({ vendorId }).sort({ ord: 1, _id: 1 }).lean();
  return domMany<MenuItem>(docs as AnyDoc[]);
}

export async function addMenuItem(item: MenuItem): Promise<MenuItem> {
  // Original semantics: new items are unshifted (appear first).
  const ord = await prependOrd(MenuItemModel, { vendorId: item.vendorId });
  await MenuItemModel.insertMany([{ ...doc(item), ord }], { session: ambientSession() });
  const v = await getVendorById(item.vendorId);
  if (v) invalidatePublicCache(v.slug);
  return item;
}

export async function updateMenuItem(
  vendorId: string,
  itemId: string,
  updater: (m: MenuItem) => MenuItem
): Promise<MenuItem | null> {
  const existing = await MenuItemModel.findOne({ _id: itemId, vendorId }).lean();
  if (!existing) return null;
  const next = updater(dom<MenuItem>(existing as AnyDoc)!);
  await MenuItemModel.replaceOne({ _id: itemId }, doc(next), { session: ambientSession() });
  const v = await getVendorById(vendorId);
  if (v) invalidatePublicCache(v.slug);
  return next;
}

export async function deleteMenuItem(vendorId: string, itemId: string): Promise<boolean> {
  const res = await MenuItemModel.deleteOne({ _id: itemId, vendorId }, { session: ambientSession() });
  if (!res.deletedCount) return false;
  const v = await getVendorById(vendorId);
  if (v) invalidatePublicCache(v.slug);
  return true;
}

// =========================================================================
// ORDERS
// =========================================================================
export async function listOrders(vendorId: string, limit = 250, before?: string): Promise<Order[]> {
  const filter: Record<string, unknown> = { vendorId };
  if (before) filter.createdAt = { $lt: before }; // ISO strings sort chronologically
  const docs = await OrderModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return domMany<Order>(docs as AnyDoc[]);
}

export async function getOrderByIdGlobal(orderId: string): Promise<Order | undefined> {
  const d = await OrderModel.findById(orderId).lean();
  return dom<Order>(d as AnyDoc);
}

export async function getOrderById(vendorId: string, orderId: string): Promise<Order | undefined> {
  const d = await OrderModel.findOne({ _id: orderId, vendorId }).lean();
  return dom<Order>(d as AnyDoc);
}

export async function addOrder(order: Order): Promise<Order> {
  await OrderModel.insertMany([doc(order)], { session: ambientSession() });
  return order;
}

export async function updateOrder(
  vendorId: string,
  orderId: string,
  updater: (o: Order) => Order
): Promise<Order | null> {
  const existing = await OrderModel.findOne({ _id: orderId, vendorId }).lean();
  if (!existing) return null;
  const next = updater(dom<Order>(existing as AnyDoc)!);
  await OrderModel.replaceOne({ _id: orderId }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteOrder(vendorId: string, orderId: string): Promise<boolean> {
  const res = await OrderModel.deleteOne({ _id: orderId, vendorId }, { session: ambientSession() });
  return res.deletedCount > 0;
}

/** Order lookup by per-order tracking token hash (cross-device recovery). */
export async function getOrderByTrackTokenHash(tokenHash: string): Promise<Order | undefined> {
  const d = await OrderModel.findOne({ trackTokenHash: tokenHash }).lean();
  return dom<Order>(d as AnyDoc);
}

/** Orders placed by a QR-menu customer session, newest first. Vendor-scoped. */
export async function listOrdersByCustomerSession(
  vendorId: string,
  customerSessionId: string,
  limit = 50
): Promise<Order[]> {
  const docs = await OrderModel.find({ vendorId, customerSessionId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(100, Math.max(1, limit)))
    .lean();
  return domMany<Order>(docs as AnyDoc[]);
}

// =========================================================================
// CUSTOMER SESSIONS (QR-menu guest continuity)
// =========================================================================
export interface CustomerSession {
  id: string;
  vendorId: string;
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: Date;
  revokedAt?: string;
}

export async function createCustomerSession(session: CustomerSession): Promise<CustomerSession> {
  await CustomerSessionModel.insertMany([doc(session)], { session: ambientSession() });
  return session;
}

export async function getCustomerSessionByTokenHash(
  vendorId: string,
  tokenHash: string
): Promise<CustomerSession | undefined> {
  const d = await CustomerSessionModel.findOne({ vendorId, tokenHash }).lean();
  return dom<CustomerSession>(d as AnyDoc);
}

export async function touchCustomerSession(id: string, expiresAt: Date): Promise<void> {
  const now = new Date().toISOString();
  await CustomerSessionModel.updateOne(
    { _id: id },
    { $set: { lastSeenAt: now, expiresAt } },
    { session: ambientSession() }
  );
}

export async function revokeCustomerSession(id: string): Promise<void> {
  await CustomerSessionModel.updateOne(
    { _id: id },
    { $set: { revokedAt: new Date().toISOString() } },
    { session: ambientSession() }
  );
}

// =========================================================================
// BILLS
// =========================================================================
export async function listBills(vendorId: string, limit = 250, before?: string): Promise<Bill[]> {
  const filter: Record<string, unknown> = { vendorId };
  if (before) filter.createdAt = { $lt: before };
  const docs = await BillModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return domMany<Bill>(docs as AnyDoc[]);
}

export async function addBill(bill: Bill): Promise<Bill> {
  await BillModel.insertMany([doc(bill)], { session: ambientSession() });
  return bill;
}

export async function deleteBill(vendorId: string, billId: string): Promise<Bill | null> {
  const existing = await BillModel.findOne({ _id: billId, vendorId }).lean();
  if (!existing) return null;
  await BillModel.deleteOne({ _id: billId }, { session: ambientSession() });
  return dom<Bill>(existing as AnyDoc)!;
}

// =========================================================================
// CUSTOMERS (CRM)
// =========================================================================
function customerEmailRegex(email: string): RegExp {
  return new RegExp(`^${escapeRegex(email)}$`, 'i');
}

async function findCustomerCandidate(order: Order, session?: mongoose.ClientSession | null) {
  const normPhone = order.customerPhone?.trim();
  const normEmail = order.customerEmail?.trim().toLowerCase();
  const normName = order.customerName.trim();
  const opts = { session: session ?? undefined, sort: { totalSpend: -1 as const } };

  if (normPhone) {
    const byPhone = await CustomerModel.findOne({ vendorId: order.vendorId, phone: normPhone }, null, opts).lean();
    if (byPhone) return byPhone;
  }
  if (normEmail) {
    const byEmail = await CustomerModel.findOne(
      { vendorId: order.vendorId, email: customerEmailRegex(normEmail) },
      null,
      opts
    ).lean();
    if (byEmail) return byEmail;
  }
  if (!normPhone && !normEmail) {
    const byName = await CustomerModel.findOne({ vendorId: order.vendorId, name: normName }, null, opts).lean();
    if (byName) return byName;
  }
  return null;
}

export async function listCustomers(vendorId: string): Promise<Customer[]> {
  const docs = await CustomerModel.find({ vendorId }).sort({ totalSpend: -1, _id: 1 }).lean();
  return domMany<Customer>(docs as AnyDoc[]);
}

export async function deleteCustomer(vendorId: string, customerId: string): Promise<boolean> {
  const res = await CustomerModel.deleteOne({ _id: customerId, vendorId }, { session: ambientSession() });
  return res.deletedCount > 0;
}

export async function upsertCustomerFromOrder(order: Order): Promise<Customer> {
  const session = ambientSession();
  const normPhone = order.customerPhone?.trim();
  const normEmail = order.customerEmail?.trim().toLowerCase();
  const normName = order.customerName.trim();

  const existing = await findCustomerCandidate(order, session);

  if (!existing) {
    const customer: Customer = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      vendorId: order.vendorId,
      name: normName,
      phone: normPhone,
      email: normEmail,
      visitCount: 1,
      totalSpend: order.total,
      lastVisitAt: order.createdAt,
      favoriteDishes: {},
      tags: ['New'],
      createdAt: order.createdAt,
    };
    for (const item of order.items) {
      customer.favoriteDishes[item.name] = (customer.favoriteDishes[item.name] || 0) + item.qty;
    }
    await CustomerModel.insertMany([doc(customer)], { session });
    return customer;
  }

  const customer = dom<Customer>(existing as AnyDoc)!;
  customer.name = normName || customer.name;
  if (normPhone) customer.phone = normPhone;
  if (normEmail) customer.email = normEmail;
  customer.visitCount += 1;
  customer.totalSpend = Number((customer.totalSpend + order.total).toFixed(2));
  customer.lastVisitAt = order.createdAt;
  for (const item of order.items) {
    customer.favoriteDishes[item.name] = (customer.favoriteDishes[item.name] || 0) + item.qty;
  }
  const tags = new Set<string>(customer.tags.filter((t) => t !== 'New'));
  if (customer.visitCount >= 2) tags.add('Repeat');
  if (customer.visitCount >= 4 || customer.totalSpend >= 3500) tags.add('VIP');
  customer.tags = Array.from(tags);

  await CustomerModel.replaceOne({ _id: customer.id }, doc(customer), { session });
  return customer;
}

// =========================================================================
// NOTIFICATIONS & CAMPAIGNS
// =========================================================================
export async function listNotificationTemplates(vendorId: string): Promise<NotificationTemplate[]> {
  const docs = await NotificationTemplateModel.find({ vendorId }).sort({ _id: 1 }).lean();
  return domMany<NotificationTemplate>(docs as AnyDoc[]);
}

export async function updateNotificationTemplate(
  vendorId: string,
  templateId: string,
  updates: { subject?: string; body?: string }
): Promise<NotificationTemplate | null> {
  const existing = await NotificationTemplateModel.findOne({ _id: templateId, vendorId }).lean();
  if (!existing) return null;
  const updated = {
    ...dom<NotificationTemplate>(existing as AnyDoc)!,
    ...(updates.subject !== undefined ? { subject: updates.subject } : {}),
    ...(updates.body !== undefined ? { body: updates.body } : {}),
  };
  await NotificationTemplateModel.replaceOne({ _id: templateId }, doc(updated), { session: ambientSession() });
  return updated;
}

const NOTIFICATION_LOG_DISPLAY_LIMIT = 200;
const NOTIFICATION_LOG_GLOBAL_CAP = 5000;

export async function listNotificationLogs(
  vendorId: string,
  limit = NOTIFICATION_LOG_DISPLAY_LIMIT,
  from?: string,
  to?: string
): Promise<NotificationLog[]> {
  const filter: Record<string, unknown> = { vendorId };
  if (from || to) {
    filter.createdAt = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lte: to } : {}),
    };
  }
  const docs = await NotificationLogModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return domMany<NotificationLog>(docs as AnyDoc[]);
}

export interface NotificationLogsPage {
  logs: NotificationLog[];
  total: number;
}

export async function listNotificationLogsPage(
  vendorId: string,
  opts: {
    page: number;
    limit: number;
    channel?: 'whatsapp' | 'email';
    status?: NotificationLog['status'];
    search?: string;
    from?: string;
    to?: string;
  }
): Promise<NotificationLogsPage> {
  const filter: Record<string, unknown> = { vendorId };
  if (opts.channel) filter.channel = opts.channel;
  if (opts.status) filter.status = opts.status;
  if (opts.from || opts.to) {
    filter.createdAt = {
      ...(opts.from ? { $gte: opts.from } : {}),
      ...(opts.to ? { $lte: opts.to } : {}),
    };
  }
  const search = opts.search?.trim();
  if (search) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { recipient: rx },
      { subject: rx },
      { templateName: rx },
      { messagePreview: rx },
    ];
  }
  const [docs, total] = await Promise.all([
    NotificationLogModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .select('vendorId orderId campaignId channel recipient subject templateName messagePreview status reason createdAt')
      .lean(),
    NotificationLogModel.countDocuments(filter),
  ]);
  return { logs: domMany<NotificationLog>(docs as AnyDoc[]), total };
}

export async function addNotificationLog(log: NotificationLog): Promise<NotificationLog> {
  await NotificationLogModel.insertMany([doc(log)], { session: ambientSession() });
  // Preserve the historical global cap (oldest-first trim beyond 5000).
  const total = await NotificationLogModel.estimatedDocumentCount();
  if (total > NOTIFICATION_LOG_GLOBAL_CAP) {
    const excess = total - NOTIFICATION_LOG_GLOBAL_CAP;
    const oldest = await NotificationLogModel.find({})
      .sort({ createdAt: 1, _id: 1 })
      .limit(excess)
      .select('_id')
      .lean();
    if (oldest.length) {
      await NotificationLogModel.deleteMany({ _id: { $in: oldest.map((d) => (d as AnyDoc)._id) } });
    }
  }
  return log;
}

export async function listCampaigns(vendorId: string): Promise<Campaign[]> {
  const docs = await CampaignModel.find({ vendorId }).sort({ createdAt: -1, _id: -1 }).lean();
  return domMany<Campaign>(docs as AnyDoc[]);
}

export async function addCampaign(campaign: Campaign): Promise<Campaign> {
  await CampaignModel.insertMany([doc(campaign)], { session: ambientSession() });
  return campaign;
}

// =========================================================================
// PLATFORM ANALYTICS (aggregation pipelines — no full-collection scans)
// =========================================================================
interface PlatformAnalytics {
  totalVendors: number;
  activeVendors: number;
  suspendedVendors: number;
  totalOrders: number;
  totalGmv: number;
  totalCustomers: number;
  revenueByVendor: {
    vendorId: string;
    name: string;
    slug: string;
    orders: number;
    revenue: number;
    customers: number;
  }[];
  hourlySeries: { label: string; orders: number; revenue: number }[];
}

export async function getPlatformAnalytics(): Promise<PlatformAnalytics> {
  if (analyticsCache && Date.now() - analyticsCache.computedAt < 2000) {
    return analyticsCache.payload as PlatformAnalytics;
  }

  const buckets = 8;
  const nowMs = Date.now();
  const bucketMs = 3 * 3600_000;
  const windowStartMs = nowMs - buckets * bucketMs;
  const windowStartIso = new Date(windowStartMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const [vendors, orderGroups, windowOrders, totalOrders, totalCustomers, customerGroups] =
    await Promise.all([
      VendorModel.find({}).select('slug status settings.restaurantName').lean(),
      OrderModel.aggregate([
        { $match: { status: { $ne: 'cancelled' } } },
        { $group: { _id: '$vendorId', orders: { $sum: 1 }, revenue: { $sum: '$total' } } },
      ]),
      OrderModel.find(
        { status: { $ne: 'cancelled' }, createdAt: { $gte: windowStartIso, $lte: nowIso } },
        { vendorId: 1, total: 1, createdAt: 1 }
      ).lean(),
      OrderModel.countDocuments({}),
      CustomerModel.countDocuments({}),
      CustomerModel.aggregate([{ $group: { _id: '$vendorId', n: { $sum: 1 } } }]),
    ]);

  const revMap = new Map<string, { orders: number; revenue: number }>();
  for (const g of orderGroups as { _id: string; orders: number; revenue: number }[]) {
    revMap.set(g._id, { orders: g.orders, revenue: g.revenue });
  }
  const custMap = new Map<string, number>();
  for (const g of customerGroups as { _id: string; n: number }[]) custMap.set(g._id, g.n);

  const bucketCounts = new Array<number>(buckets).fill(0);
  const bucketRevs = new Array<number>(buckets).fill(0);
  for (const o of windowOrders as { total?: number; createdAt?: string }[]) {
    const t = Date.parse(o.createdAt || '');
    if (!Number.isFinite(t)) continue;
    const idx = Math.min(buckets - 1, Math.max(0, Math.floor((t - windowStartMs) / bucketMs)));
    bucketCounts[idx] += 1;
    bucketRevs[idx] += Number(o.total) || 0;
  }

  let activeVendors = 0;
  let suspendedVendors = 0;
  let totalGmv = 0;
  for (const stat of revMap.values()) totalGmv += stat.revenue;

  const revenueByVendor = domMany<Vendor>(vendors as AnyDoc[])
    .map((v) => {
      if (v.status === 'active') activeVendors += 1;
      else suspendedVendors += 1;
      const stat = revMap.get(v.id) || { orders: 0, revenue: 0 };
      return {
        vendorId: v.id,
        name: v.settings.restaurantName,
        slug: v.slug,
        orders: stat.orders,
        revenue: Number(stat.revenue.toFixed(2)),
        customers: custMap.get(v.id) || 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const hourlySeries = bucketCounts.map((orders, i) => {
    const end = windowStartMs + (i + 1) * bucketMs;
    return {
      label: new Date(end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      orders,
      revenue: Number(bucketRevs[i].toFixed(2)),
    };
  });

  const payload: PlatformAnalytics = {
    totalVendors: vendors.length,
    activeVendors,
    suspendedVendors,
    totalOrders,
    totalGmv: Number(totalGmv.toFixed(2)),
    totalCustomers,
    revenueByVendor,
    hourlySeries,
  };
  analyticsCache = { computedAt: Date.now(), payload };
  return payload;
}

// =========================================================================
// REVIEWS
// =========================================================================
export function sanitizeReview(review: Review): Review {
  return review;
}

export async function listReviews(vendorId: string): Promise<Review[]> {
  const docs = await ReviewModel.find({ vendorId }).sort({ createdAt: -1, _id: -1 }).lean();
  return domMany<Review>(docs as AnyDoc[]);
}

/** Only published reviews, newest first — bounded for public display. */
export async function listPublishedReviews(vendorId: string, limit = 50): Promise<Review[]> {
  const docs = await ReviewModel.find({ vendorId, status: 'published' })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();
  return domMany<Review>(docs as AnyDoc[]);
}

/** Aggregate stats over ALL published reviews without loading them. */
export async function getPublishedReviewStats(vendorId: string): Promise<{ average: number; count: number }> {
  const [row] = await ReviewModel.aggregate<{ _id: null; sum: number; count: number }>([
    { $match: { vendorId, status: 'published' } },
    { $group: { _id: null, sum: { $sum: '$rating' }, count: { $sum: 1 } } },
  ]);
  const count = row?.count || 0;
  return { average: count ? Number(((row?.sum || 0) / count).toFixed(1)) : 0, count };
}

/** Reviews created at/after `sinceIso` — bounded window for duplicate checks. */
export async function listRecentReviews(vendorId: string, sinceIso: string, limit = 100): Promise<Review[]> {
  const docs = await ReviewModel.find({ vendorId, createdAt: { $gte: sinceIso } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  return domMany<Review>(docs as AnyDoc[]);
}

export async function getReviewById(reviewId: string): Promise<Review | undefined> {
  const d = await ReviewModel.findById(reviewId).lean();
  return dom<Review>(d as AnyDoc);
}

export async function findReviewByOrderId(vendorId: string, orderId: string): Promise<Review | undefined> {
  const d = await ReviewModel.findOne({ vendorId, orderId }).lean();
  return dom<Review>(d as AnyDoc);
}

export async function addReview(review: Review): Promise<Review> {
  await ReviewModel.insertMany([doc(review)], { session: ambientSession() });
  return review;
}

export async function updateReview(reviewId: string, updater: (r: Review) => Review): Promise<Review | null> {
  const existing = await ReviewModel.findById(reviewId).lean();
  if (!existing) return null;
  const next = updater(dom<Review>(existing as AnyDoc)!);
  await ReviewModel.replaceOne({ _id: reviewId }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteReview(reviewId: string): Promise<boolean> {
  const res = await ReviewModel.deleteOne({ _id: reviewId }, { session: ambientSession() });
  return res.deletedCount > 0;
}

// =========================================================================
// VENDOR ROLES & STAFF USERS (RBAC)
// =========================================================================
export function sanitizeVendor(vendor: Vendor): Vendor {
  const { passwordHash: _ph, ...safe } = vendor;
  return safe;
}

export function sanitizeVendorUser(user: VendorUser): Omit<VendorUser, 'passwordHash'> {
  const { passwordHash: _ph, ...safe } = user;
  return safe;
}

export async function listVendorRoles(vendorId: string): Promise<VendorRole[]> {
  let docs = await RoleModel.find({ vendorId }).sort({ ord: 1, _id: 1 }).lean();
  if (!docs.length) {
    // Lazily seed starter roles (idempotent — deterministic IDs).
    const defaults = defaultVendorRoles(vendorId);
    try {
      await RoleModel.insertMany(
        defaults.map((r, i) => ({ ...doc(r), ord: i })),
        { ordered: false, session: ambientSession() }
      );
    } catch {
      // duplicates already exist — re-read below
    }
    docs = await RoleModel.find({ vendorId }).sort({ ord: 1, _id: 1 }).lean();
  }
  return domMany<VendorRole>(docs as AnyDoc[]);
}

export async function getVendorRoleById(roleId: string): Promise<VendorRole | undefined> {
  const d = await RoleModel.findById(roleId).lean();
  return dom<VendorRole>(d as AnyDoc);
}

export async function addVendorRole(role: VendorRole): Promise<VendorRole> {
  const ord = await nextOrd(RoleModel, { vendorId: role.vendorId });
  await RoleModel.insertMany([{ ...doc(role), ord }], { session: ambientSession() });
  return role;
}

export async function updateVendorRole(
  roleId: string,
  updater: (r: VendorRole) => VendorRole
): Promise<VendorRole | null> {
  const existing = await RoleModel.findById(roleId).lean();
  if (!existing) return null;
  const next = updater(dom<VendorRole>(existing as AnyDoc)!);
  await RoleModel.replaceOne({ _id: roleId }, doc(next), { session: ambientSession() });
  return next;
}

export async function deleteVendorRole(roleId: string): Promise<boolean> {
  const res = await RoleModel.deleteOne({ _id: roleId }, { session: ambientSession() });
  return res.deletedCount > 0;
}

export async function listVendorUsers(vendorId: string): Promise<VendorUser[]> {
  const docs = await UserModel.find({ vendorId, role: 'staff' })
    .sort({ ord: 1, _id: 1 })
    .lean();
  return (docs as unknown as UserDoc[]).map(userToVendorUser);
}

export async function getVendorUserById(userId: string): Promise<VendorUser | undefined> {
  const docu = await UserModel.findOne({ _id: userId, role: 'staff' }).lean();
  return docu ? userToVendorUser(docu as unknown as UserDoc) : undefined;
}

export async function addVendorUser(user: VendorUser): Promise<VendorUser> {
  const ord = await nextOrd(UserModel, { vendorId: user.vendorId, role: 'staff' });
  await UserModel.insertMany([stripUndefined({
    _id: user.id,
    scope: 'vendor',
    vendorId: user.vendorId,
    role: 'staff',
    roleId: user.roleId,
    name: user.name,
    username: user.username,
    ...credKeys(user.username, user.email),
    email: user.email,
    passwordHash: user.passwordHash,
    active: user.active,
    ord,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  })], { session: ambientSession() });
  return user;
}

export async function updateVendorUser(
  userId: string,
  updater: (u: VendorUser) => VendorUser
): Promise<VendorUser | null> {
  const existing = await UserModel.findOne({ _id: userId, role: 'staff' }).lean();
  if (!existing) return null;
  const prev = userToVendorUser(existing as unknown as UserDoc);
  const next = updater(prev);
  await UserModel.replaceOne(
    { _id: userId },
    stripUndefined({
      _id: userId,
      scope: 'vendor',
      vendorId: next.vendorId,
      role: 'staff',
      roleId: next.roleId,
      name: next.name,
      username: next.username,
      ...credKeys(next.username, next.email),
      email: next.email,
      passwordHash: next.passwordHash,
      active: next.active,
      ord: (existing as { ord?: number }).ord,
      createdAt: next.createdAt,
      updatedAt: next.updatedAt,
    }),
    { session: ambientSession() }
  );
  return next;
}

export async function deleteVendorUser(userId: string): Promise<boolean> {
  const res = await UserModel.deleteOne({ _id: userId, role: 'staff' }, { session: ambientSession() });
  return res.deletedCount > 0;
}

// True when every permission in `requested` is also granted in `granted`.
export function permissionsWithinScope(
  requested: VendorPermissions,
  granted: VendorPermissions
): boolean {
  for (const [mod, actions] of Object.entries(requested) as [keyof VendorPermissions, string[] | undefined][]) {
    if (!actions || actions.length === 0) continue;
    const allowed = granted[mod] || [];
    for (const a of actions) {
      if (!allowed.includes(a)) return false;
    }
  }
  return true;
}

// Re-exports for services that need models / transactions / counters.
export { withTransaction, ambientSession };
export {
  AuditLogModel,
  BillModel,
  CampaignModel,
  CounterModel,
  CustomerModel,
  CustomerSessionModel,
  LoginBrandingDraftModel,
  MenuCategoryModel,
  MenuItemModel,
  NotificationLogModel,
  NotificationTemplateModel,
  OfferRedemptionModel,
  OfferUsageCounterModel,
  OrderModel,
  PaymentIntentModel,
  PaymentModel,
  PlatformSettingsModel,
  RealtimeEventModel,
  ReviewModel,
  RoleModel,
  TableModel,
  UserModel,
  VendorModel,
};
export { nextSequence, formatOrderNumber, formatBillNumber, ensureCounterAtLeast } from './counters.js';
