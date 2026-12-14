import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import type {
  Bill,
  Campaign,
  Customer,
  DiningTable,
  MenuItem,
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
  createInitialSeedState,
  defaultOrderTypes,
  defaultPaymentMethods,
  defaultPlatformSettings,
  defaultVendorOfferPopup,
  defaultVendorOffers,
  defaultVendorRoles,
  defaultVendorSeo,
  type DatabaseState,
} from './seed.js';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'tablecraft_db.json');

let state: DatabaseState | null = null;
let mongoConnected = false;
let lastKnownRev = 0;
let lastSyncCheck = 0;

// On Vercel the function may freeze as soon as the response is sent, so the
// debounced write-behind flush must be handed to waitUntil() to survive.
let waitUntilFn: ((promise: Promise<unknown>) => void) | null = null;
if (process.env.VERCEL) {
  try {
    waitUntilFn = (await import('@vercel/functions')).waitUntil;
  } catch {
    waitUntilFn = null;
  }
}

// =========================================================================
// O(1) IN-MEMORY INDEXES FOR 1,000+ CONCURRENT ORDERS & FAST CRM LOOKUPS
// =========================================================================
const vendorById = new Map<string, Vendor>();
const vendorBySlug = new Map<string, Vendor>();
const vendorByCredential = new Map<string, Vendor>();
const adminByCredential = new Map<string, SuperAdminAccount>();
const tableById = new Map<string, DiningTable>();
const tableByVendorAndNumber = new Map<string, DiningTable>();
const orderById = new Map<string, Order>();
const ordersByVendor = new Map<string, Order[]>();
const menuByVendor = new Map<string, MenuItem[]>();
const tablesByVendor = new Map<string, DiningTable[]>();
const billsByVendor = new Map<string, Bill[]>();
const templatesByVendor = new Map<string, NotificationTemplate[]>();
const logsByVendor = new Map<string, NotificationLog[]>();
const campaignsByVendor = new Map<string, Campaign[]>();
const customersByVendor = new Map<string, Customer[]>();
const customerByLookupKey = new Map<string, Customer>();
const reviewsByVendor = new Map<string, Review[]>();
const reviewById = new Map<string, Review>();
const rolesByVendor = new Map<string, VendorRole[]>();
const roleById = new Map<string, VendorRole>();
const usersByVendor = new Map<string, VendorUser[]>();
const vendorUserById = new Map<string, VendorUser>();
const vendorUserCredential = new Map<string, VendorUser>();

const publicStorefrontCache = new Map<string, string>();
let publicVendorsListJsonCache: string | null = null;
let publicPlatformJsonCache: string | null = null;
let analyticsCache: { computedAt: number; payload: ReturnType<typeof computePlatformAnalytics> } | null = null;

const AppStateSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    rev: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const AppStateModel =
  mongoose.models.TableCraftState || mongoose.model('TableCraftState', AppStateSchema);

function indexVendorCredentials(v: Vendor): void {
  if (v.loginEmail) vendorByCredential.set(v.loginEmail.trim().toLowerCase(), v);
  if (v.loginUsername) vendorByCredential.set(v.loginUsername.trim().toLowerCase(), v);
}

function rebuildIndexes(db: DatabaseState): void {
  vendorById.clear();
  vendorBySlug.clear();
  vendorByCredential.clear();
  adminByCredential.clear();
  tableById.clear();
  tableByVendorAndNumber.clear();
  orderById.clear();
  ordersByVendor.clear();
  menuByVendor.clear();
  tablesByVendor.clear();
  billsByVendor.clear();
  templatesByVendor.clear();
  logsByVendor.clear();
  campaignsByVendor.clear();
  customersByVendor.clear();
  customerByLookupKey.clear();
  reviewsByVendor.clear();
  reviewById.clear();
  rolesByVendor.clear();
  roleById.clear();
  usersByVendor.clear();
  vendorUserById.clear();
  vendorUserCredential.clear();
  publicStorefrontCache.clear();
  publicVendorsListJsonCache = null;
  publicPlatformJsonCache = null;
  analyticsCache = null;

  for (const a of db.superAdmins) {
    if (a.email) adminByCredential.set(a.email.trim().toLowerCase(), a);
    if (a.username) adminByCredential.set(a.username.trim().toLowerCase(), a);
  }

  for (const v of db.vendors) {
    vendorById.set(v.id, v);
    vendorBySlug.set(v.slug.toLowerCase(), v);
    indexVendorCredentials(v);
  }

  for (const t of db.tables) {
    tableById.set(t.id, t);
    tableByVendorAndNumber.set(`${t.vendorId}:${t.number.toLowerCase()}`, t);
    const list = tablesByVendor.get(t.vendorId) || [];
    list.push(t);
    tablesByVendor.set(t.vendorId, list);
  }

  for (const m of db.menuItems) {
    const list = menuByVendor.get(m.vendorId) || [];
    list.push(m);
    menuByVendor.set(m.vendorId, list);
  }

  const sortedOrders = [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const o of sortedOrders) {
    orderById.set(o.id, o);
    const list = ordersByVendor.get(o.vendorId) || [];
    list.push(o);
    ordersByVendor.set(o.vendorId, list);
  }

  const sortedBills = [...db.bills].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const b of sortedBills) {
    const list = billsByVendor.get(b.vendorId) || [];
    list.push(b);
    billsByVendor.set(b.vendorId, list);
  }

  for (const tpl of db.notificationTemplates) {
    const list = templatesByVendor.get(tpl.vendorId) || [];
    list.push(tpl);
    templatesByVendor.set(tpl.vendorId, list);
  }

  const sortedLogs = [...db.notificationLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const l of sortedLogs) {
    const list = logsByVendor.get(l.vendorId) || [];
    if (list.length < 200) {
      list.push(l);
      logsByVendor.set(l.vendorId, list);
    }
  }

  const sortedCampaigns = [...db.campaigns].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const c of sortedCampaigns) {
    const list = campaignsByVendor.get(c.vendorId) || [];
    list.push(c);
    campaignsByVendor.set(c.vendorId, list);
  }

  const sortedCustomers = [...db.customers].sort((a, b) => b.totalSpend - a.totalSpend);
  for (const c of sortedCustomers) {
    const list = customersByVendor.get(c.vendorId) || [];
    list.push(c);
    customersByVendor.set(c.vendorId, list);
    indexCustomer(c);
  }

  const sortedReviews = [...(db.reviews || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const r of sortedReviews) {
    reviewById.set(r.id, r);
    const list = reviewsByVendor.get(r.vendorId) || [];
    list.push(r);
    reviewsByVendor.set(r.vendorId, list);
  }

  for (const role of db.vendorRoles || []) {
    roleById.set(role.id, role);
    const list = rolesByVendor.get(role.vendorId) || [];
    list.push(role);
    rolesByVendor.set(role.vendorId, list);
  }

  for (const u of db.vendorUsers || []) {
    vendorUserById.set(u.id, u);
    if (u.username) vendorUserCredential.set(`u:${u.username.trim().toLowerCase()}`, u);
    if (u.email) vendorUserCredential.set(`e:${u.email.trim().toLowerCase()}`, u);
    const list = usersByVendor.get(u.vendorId) || [];
    list.push(u);
    usersByVendor.set(u.vendorId, list);
  }
}

function indexCustomer(c: Customer): void {
  if (c.phone) customerByLookupKey.set(`${c.vendorId}:p:${c.phone.trim()}`, c);
  if (c.email) customerByLookupKey.set(`${c.vendorId}:e:${c.email.trim().toLowerCase()}`, c);
  customerByLookupKey.set(`${c.vendorId}:n:${c.name.trim().toLowerCase()}`, c);
}

// =========================================================================
// COALESCED ASYNC WRITE-BEHIND PERSISTENCE (NON-BLOCKING UNDER HIGH LOAD)
// =========================================================================
let dirty = false;
let flushing = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flushToStorage(): Promise<void> {
  if (flushing || !dirty) return;
  flushing = true;
  dirty = false;

  const snapshot = getState();
  try {
    if (mongoConnected) {
      const doc = await AppStateModel.findOneAndUpdate(
        { key: 'primary' },
        { $set: { payload: snapshot }, $inc: { rev: 1 } },
        { upsert: true, new: true, select: 'rev' }
      ).lean();
      const remoteRev = typeof (doc as { rev?: number } | null)?.rev === 'number' ? (doc as { rev: number }).rev : lastKnownRev + 1;
      lastKnownRev = remoteRev;
    } else {
      await fsPromises.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DB_FILE}.tmp`;
      await fsPromises.writeFile(tmpFile, JSON.stringify(snapshot), 'utf8');
      await fsPromises.rename(tmpFile, DB_FILE);
    }
  } catch (err) {
    console.warn('Async persistence warning:', (err as Error).message);
    dirty = true;
  } finally {
    flushing = false;
    if (dirty) {
      schedulePersist();
    }
  }
}

export function schedulePersist(): void {
  dirty = true;
  if (waitUntilFn) {
    waitUntilFn(
      (async () => {
        await new Promise((resolve) => setTimeout(resolve, 250));
        await flushToStorage();
      })()
    );
    return;
  }
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushToStorage();
  }, 350);
}

export async function persistState(): Promise<void> {
  schedulePersist();
}

export function invalidatePublicCache(slug?: string): void {
  publicVendorsListJsonCache = null;
  if (slug) {
    publicStorefrontCache.delete(slug.toLowerCase());
  } else {
    publicStorefrontCache.clear();
  }
}

export function getPublicCache(slug: string): string | undefined {
  return publicStorefrontCache.get(slug.toLowerCase());
}

export function setPublicCache(slug: string, payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicStorefrontCache.set(slug.toLowerCase(), json);
  return json;
}

export function getPublicVendorsListJsonCache(): string | null {
  return publicVendorsListJsonCache;
}

export function setPublicVendorsListJsonCache(payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicVendorsListJsonCache = json;
  return json;
}

export function getPublicPlatformJsonCache(): string | null {
  return publicPlatformJsonCache;
}

export function setPublicPlatformJsonCache(payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  publicPlatformJsonCache = json;
  return json;
}

function normalizeDatabaseState(db: DatabaseState): void {
  const defPlatform = defaultPlatformSettings();
  if (!db.platformSettings) {
    db.platformSettings = defPlatform;
  } else {
    if (!db.platformSettings.seo) {
      db.platformSettings.seo = defPlatform.seo;
    }
    if (!db.platformSettings.specialOffers) {
      db.platformSettings.specialOffers = defPlatform.specialOffers;
    }
    if (!db.platformSettings.offerPopup) {
      db.platformSettings.offerPopup = defPlatform.offerPopup;
    }
  }

  for (const v of db.vendors) {
    if (v.entitlements?.sidebarModules) {
      if (v.entitlements.sidebarModules.offers === undefined) {
        v.entitlements.sidebarModules.offers = true;
      }
      if (v.entitlements.sidebarModules.reviews === undefined) {
        v.entitlements.sidebarModules.reviews = true;
      }
      if (v.entitlements.sidebarModules.users === undefined) {
        v.entitlements.sidebarModules.users = true;
      }
    }
    if (!v.settings.orderTypes) {
      v.settings.orderTypes = defaultOrderTypes();
    }
    if (!v.settings.paymentMethods) {
      v.settings.paymentMethods = defaultPaymentMethods(`${v.slug.replace(/[^a-z0-9]/g, '')}@upi`);
    }
    if (!v.settings.seo) {
      v.settings.seo = defaultVendorSeo(
        v.settings.restaurantName,
        v.settings.cuisineType,
        v.settings.tagline,
        v.settings.heroBannerUrl
      );
    }
    if (!Array.isArray(v.settings.menuCategories)) {
      const derivedCats = Array.from(
        new Set(
          db.menuItems
            .filter((m) => m.vendorId === v.id && m.category?.trim())
            .map((m) => m.category.trim())
        )
      );
      v.settings.menuCategories = derivedCats;
    }
    if (!v.settings.specialOffers) {
      v.settings.specialOffers = defaultVendorOffers(v.settings.restaurantName, v.slug);
    }
    if (!v.settings.offerPopup) {
      v.settings.offerPopup = defaultVendorOfferPopup(
        v.settings.restaurantName,
        v.slug,
        v.settings.heroBannerUrl
      );
    }
  }

  for (const o of db.orders) {
    if (!o.orderType) {
      o.orderType = o.tableId || o.tableNumber ? 'dine_in' : 'takeaway';
    }
  }

  db.reviews ??= [];
  db.vendorRoles ??= [];
  db.vendorUsers ??= [];
}

export async function initStore(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI?.trim();
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 4000 });
      mongoConnected = true;
      const existing = await AppStateModel.findOne({ key: 'primary' }).lean();
      if (existing && (existing as { payload?: DatabaseState }).payload) {
        state = (existing as { payload: DatabaseState }).payload;
        lastKnownRev = typeof (existing as { rev?: number }).rev === 'number' ? (existing as { rev: number }).rev : 0;
        normalizeDatabaseState(state);
        rebuildIndexes(state);
        lastSyncCheck = Date.now();
        return;
      }
      state = createInitialSeedState();
      normalizeDatabaseState(state);
      rebuildIndexes(state);
      await AppStateModel.create({ key: 'primary', payload: state });
      lastKnownRev = 0;
      lastSyncCheck = Date.now();
      return;
    } catch (err) {
      console.warn('MongoDB unavailable, falling back to local JSON persistence:', (err as Error).message);
      mongoConnected = false;
    }
  }

  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      state = JSON.parse(raw) as DatabaseState;
      normalizeDatabaseState(state);
      rebuildIndexes(state);
      return;
    } catch {
      // Corrupt file fallback to fresh seed
    }
  }

  state = createInitialSeedState();
  normalizeDatabaseState(state);
  rebuildIndexes(state);
  dirty = true;
  await flushToStorage();
}

export function isMongoConnected(): boolean {
  return mongoConnected;
}

// Serverless instances each cache the whole state in memory. Poll Mongo for a
// newer revision (throttled) so writes made by other instances become visible.
const SYNC_INTERVAL_MS = 1500;
export async function syncStoreIfStale(): Promise<void> {
  if (!mongoConnected || !state) return;
  const now = Date.now();
  if (now - lastSyncCheck < SYNC_INTERVAL_MS) return;
  lastSyncCheck = now;
  try {
    const meta = await AppStateModel.findOne({ key: 'primary' }).select('rev').lean();
    const remoteRev = typeof (meta as { rev?: number } | null)?.rev === 'number' ? (meta as { rev: number }).rev : 0;
    if (remoteRev === lastKnownRev) return;
    const doc = await AppStateModel.findOne({ key: 'primary' }).lean();
    const payload = (doc as { payload?: DatabaseState } | null)?.payload;
    if (!payload) {
      lastKnownRev = remoteRev;
      return;
    }
    state = payload;
    normalizeDatabaseState(state);
    rebuildIndexes(state);
    lastKnownRev = remoteRev;
  } catch {
    // Transient Mongo errors: keep serving the in-memory state
  }
}

function getState(): DatabaseState {
  if (!state) {
    state = createInitialSeedState();
    rebuildIndexes(state);
  }
  return state;
}

export function sanitizeVendor(vendor: Vendor): Vendor {
  const { passwordHash: _ph, ...safe } = vendor;
  return safe;
}

// =========================================================================
// PLATFORM SETTINGS
// =========================================================================
export async function getPlatformSettings(): Promise<PlatformSettings> {
  return getState().platformSettings || defaultPlatformSettings();
}

export async function updatePlatformSettings(
  updates: Partial<PlatformSettings>
): Promise<PlatformSettings> {
  const db = getState();
  const current = db.platformSettings || defaultPlatformSettings();
  const next: PlatformSettings = {
    ...current,
    ...updates,
    socialLinks: {
      ...current.socialLinks,
      ...(updates.socialLinks || {}),
    },
    seo: {
      ...(current.seo || defaultPlatformSettings().seo!),
      ...(updates.seo || {}),
    },
    specialOffers: updates.specialOffers !== undefined ? updates.specialOffers : current.specialOffers,
    offerPopup: updates.offerPopup
      ? {
          ...(current.offerPopup || defaultPlatformSettings().offerPopup!),
          ...updates.offerPopup,
        }
      : current.offerPopup,
    updatedAt: new Date().toISOString(),
  };
  db.platformSettings = next;
  publicPlatformJsonCache = null;
  schedulePersist();
  return next;
}

// =========================================================================
// AUTH & VENDORS
// =========================================================================
export async function findSuperAdminByCredential(identifier: string): Promise<SuperAdminAccount | undefined> {
  return adminByCredential.get(identifier.trim().toLowerCase());
}

export async function findVendorByCredential(identifier: string): Promise<Vendor | undefined> {
  return vendorByCredential.get(identifier.trim().toLowerCase());
}

export async function listVendors(): Promise<Vendor[]> {
  return getState().vendors.map(sanitizeVendor);
}

export async function getVendorById(vendorId: string): Promise<Vendor | undefined> {
  return vendorById.get(vendorId);
}

export async function getVendorBySlug(slug: string): Promise<Vendor | undefined> {
  return vendorBySlug.get(slug.trim().toLowerCase());
}

export async function addVendor(
  vendor: Vendor,
  initialTables: DiningTable[],
  initialTemplates: NotificationTemplate[]
): Promise<Vendor> {
  const db = getState();
  db.vendors.unshift(vendor);
  vendorById.set(vendor.id, vendor);
  vendorBySlug.set(vendor.slug.toLowerCase(), vendor);
  indexVendorCredentials(vendor);

  db.tables.push(...initialTables);
  const tblList = tablesByVendor.get(vendor.id) || [];
  for (const t of initialTables) {
    tableById.set(t.id, t);
    tableByVendorAndNumber.set(`${t.vendorId}:${t.number.toLowerCase()}`, t);
    tblList.push(t);
  }
  tablesByVendor.set(vendor.id, tblList);

  db.notificationTemplates.push(...initialTemplates);
  const tplList = templatesByVendor.get(vendor.id) || [];
  tplList.push(...initialTemplates);
  templatesByVendor.set(vendor.id, tplList);

  invalidatePublicCache(vendor.slug);
  analyticsCache = null;
  schedulePersist();
  return sanitizeVendor(vendor);
}

export async function updateVendor(vendorId: string, updater: (v: Vendor) => Vendor): Promise<Vendor | null> {
  const db = getState();
  const idx = db.vendors.findIndex((v) => v.id === vendorId);
  if (idx === -1) return null;
  const prev = db.vendors[idx];
  const prevSlug = prev.slug.toLowerCase();
  const prevEmail = prev.loginEmail?.trim().toLowerCase();
  const prevUser = prev.loginUsername?.trim().toLowerCase();

  const next = updater(prev);
  db.vendors[idx] = next;

  vendorById.set(next.id, next);
  if (prevSlug !== next.slug.toLowerCase()) {
    vendorBySlug.delete(prevSlug);
  }
  vendorBySlug.set(next.slug.toLowerCase(), next);
  if (prevEmail) vendorByCredential.delete(prevEmail);
  if (prevUser) vendorByCredential.delete(prevUser);
  indexVendorCredentials(next);

  invalidatePublicCache(prevSlug);
  invalidatePublicCache(next.slug);
  analyticsCache = null;

  schedulePersist();
  return sanitizeVendor(next);
}

export async function deleteVendor(vendorId: string): Promise<Vendor | null> {
  const db = getState();
  const idx = db.vendors.findIndex((v) => v.id === vendorId);
  if (idx === -1) return null;
  const removed = db.vendors[idx];

  db.vendors.splice(idx, 1);
  db.tables = db.tables.filter((t) => t.vendorId !== vendorId);
  db.menuItems = db.menuItems.filter((m) => m.vendorId !== vendorId);
  db.orders = db.orders.filter((o) => o.vendorId !== vendorId);
  db.bills = db.bills.filter((b) => b.vendorId !== vendorId);
  db.customers = db.customers.filter((c) => c.vendorId !== vendorId);
  db.notificationTemplates = db.notificationTemplates.filter((t) => t.vendorId !== vendorId);
  db.notificationLogs = db.notificationLogs.filter((l) => l.vendorId !== vendorId);
  db.campaigns = db.campaigns.filter((c) => c.vendorId !== vendorId);
  db.reviews = db.reviews.filter((r) => r.vendorId !== vendorId);
  db.vendorRoles = db.vendorRoles.filter((r) => r.vendorId !== vendorId);
  db.vendorUsers = db.vendorUsers.filter((u) => u.vendorId !== vendorId);

  rebuildIndexes(db);
  invalidatePublicCache();
  analyticsCache = null;
  schedulePersist();
  return removed;
}

// =========================================================================
// TABLES
// =========================================================================
export async function listTables(vendorId: string): Promise<DiningTable[]> {
  return tablesByVendor.get(vendorId) || [];
}

export async function getTableById(vendorId: string, tableId: string): Promise<DiningTable | undefined> {
  const t = tableById.get(tableId);
  return t && t.vendorId === vendorId ? t : undefined;
}

export async function getTableByNumber(vendorId: string, tableNumber: string): Promise<DiningTable | undefined> {
  const norm = tableNumber.trim().toLowerCase();
  return (
    tableByVendorAndNumber.get(`${vendorId}:${norm}`) ||
    (tableById.get(tableNumber)?.vendorId === vendorId ? tableById.get(tableNumber) : undefined)
  );
}

export async function addTable(table: DiningTable): Promise<DiningTable> {
  getState().tables.push(table);
  tableById.set(table.id, table);
  tableByVendorAndNumber.set(`${table.vendorId}:${table.number.toLowerCase()}`, table);
  const list = tablesByVendor.get(table.vendorId) || [];
  list.push(table);
  tablesByVendor.set(table.vendorId, list);
  const v = vendorById.get(table.vendorId);
  if (v) invalidatePublicCache(v.slug);
  schedulePersist();
  return table;
}

export async function updateTable(
  vendorId: string,
  tableId: string,
  updater: (t: DiningTable) => DiningTable
): Promise<DiningTable | null> {
  const db = getState();
  const existing = tableById.get(tableId);
  if (!existing || existing.vendorId !== vendorId) return null;
  const next = updater(existing);
  const idx = db.tables.findIndex((t) => t.id === tableId);
  if (idx !== -1) db.tables[idx] = next;
  tableById.set(next.id, next);
  tableByVendorAndNumber.set(`${next.vendorId}:${next.number.toLowerCase()}`, next);
  const list = tablesByVendor.get(vendorId);
  if (list) {
    const lIdx = list.findIndex((t) => t.id === tableId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  schedulePersist();
  return next;
}

export async function deleteTable(vendorId: string, tableId: string): Promise<boolean> {
  const db = getState();
  const existing = tableById.get(tableId);
  if (!existing || existing.vendorId !== vendorId) return false;
  db.tables = db.tables.filter((t) => t.id !== tableId);
  tableById.delete(tableId);
  tableByVendorAndNumber.delete(`${vendorId}:${existing.number.toLowerCase()}`);
  const list = tablesByVendor.get(vendorId);
  if (list) {
    tablesByVendor.set(
      vendorId,
      list.filter((t) => t.id !== tableId)
    );
  }
  const v = vendorById.get(vendorId);
  if (v) invalidatePublicCache(v.slug);
  schedulePersist();
  return true;
}

// =========================================================================
// MENU ITEMS
// =========================================================================
export async function listMenuItems(vendorId: string): Promise<MenuItem[]> {
  return menuByVendor.get(vendorId) || [];
}

export async function addMenuItem(item: MenuItem): Promise<MenuItem> {
  getState().menuItems.unshift(item);
  const list = menuByVendor.get(item.vendorId) || [];
  list.unshift(item);
  menuByVendor.set(item.vendorId, list);
  const v = vendorById.get(item.vendorId);
  if (v) invalidatePublicCache(v.slug);
  schedulePersist();
  return item;
}

export async function updateMenuItem(
  vendorId: string,
  itemId: string,
  updater: (m: MenuItem) => MenuItem
): Promise<MenuItem | null> {
  const db = getState();
  const idx = db.menuItems.findIndex((m) => m.vendorId === vendorId && m.id === itemId);
  if (idx === -1) return null;
  const next = updater(db.menuItems[idx]);
  db.menuItems[idx] = next;
  const list = menuByVendor.get(vendorId);
  if (list) {
    const lIdx = list.findIndex((m) => m.id === itemId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  const v = vendorById.get(vendorId);
  if (v) invalidatePublicCache(v.slug);
  schedulePersist();
  return next;
}

export async function deleteMenuItem(vendorId: string, itemId: string): Promise<boolean> {
  const db = getState();
  const before = db.menuItems.length;
  db.menuItems = db.menuItems.filter((m) => !(m.vendorId === vendorId && m.id === itemId));
  if (db.menuItems.length === before) return false;
  const list = menuByVendor.get(vendorId);
  if (list) {
    menuByVendor.set(
      vendorId,
      list.filter((m) => m.id !== itemId)
    );
  }
  const v = vendorById.get(vendorId);
  if (v) invalidatePublicCache(v.slug);
  schedulePersist();
  return true;
}

// =========================================================================
// ORDERS (O(1) INDEXED FOR HIGH CONCURRENCY)
// =========================================================================
export async function listOrders(vendorId: string, limit = 250): Promise<Order[]> {
  const list = ordersByVendor.get(vendorId) || [];
  return list.length > limit ? list.slice(0, limit) : list;
}

export async function getOrderByIdGlobal(orderId: string): Promise<Order | undefined> {
  return orderById.get(orderId);
}

export async function getOrderById(vendorId: string, orderId: string): Promise<Order | undefined> {
  const o = orderById.get(orderId);
  return o && o.vendorId === vendorId ? o : undefined;
}

export async function addOrder(order: Order): Promise<Order> {
  getState().orders.unshift(order);
  orderById.set(order.id, order);
  const list = ordersByVendor.get(order.vendorId) || [];
  list.unshift(order);
  ordersByVendor.set(order.vendorId, list);
  analyticsCache = null;
  schedulePersist();
  return order;
}

export async function updateOrder(
  vendorId: string,
  orderId: string,
  updater: (o: Order) => Order
): Promise<Order | null> {
  const existing = orderById.get(orderId);
  if (!existing || existing.vendorId !== vendorId) return null;
  const next = updater(existing);
  orderById.set(orderId, next);

  const db = getState();
  const idx = db.orders.findIndex((o) => o.id === orderId);
  if (idx !== -1) db.orders[idx] = next;

  const list = ordersByVendor.get(vendorId);
  if (list) {
    const lIdx = list.findIndex((o) => o.id === orderId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  analyticsCache = null;
  schedulePersist();
  return next;
}

export async function deleteOrder(vendorId: string, orderId: string): Promise<boolean> {
  const db = getState();
  const before = db.orders.length;
  db.orders = db.orders.filter((o) => !(o.vendorId === vendorId && o.id === orderId));
  if (db.orders.length === before) return false;
  orderById.delete(orderId);
  const list = ordersByVendor.get(vendorId);
  if (list) {
    ordersByVendor.set(
      vendorId,
      list.filter((o) => o.id !== orderId)
    );
  }
  analyticsCache = null;
  schedulePersist();
  return true;
}

// =========================================================================
// BILLS (O(1) INDEXED)
// =========================================================================
export async function listBills(vendorId: string, limit = 250): Promise<Bill[]> {
  const list = billsByVendor.get(vendorId) || [];
  return list.length > limit ? list.slice(0, limit) : list;
}

export async function addBill(bill: Bill): Promise<Bill> {
  getState().bills.unshift(bill);
  const list = billsByVendor.get(bill.vendorId) || [];
  list.unshift(bill);
  billsByVendor.set(bill.vendorId, list);
  schedulePersist();
  return bill;
}

export async function deleteBill(vendorId: string, billId: string): Promise<Bill | null> {
  const db = getState();
  const idx = db.bills.findIndex((b) => b.vendorId === vendorId && b.id === billId);
  if (idx === -1) return null;
  const [removed] = db.bills.splice(idx, 1);
  const list = billsByVendor.get(vendorId) || [];
  const vi = list.findIndex((b) => b.id === billId);
  if (vi !== -1) list.splice(vi, 1);
  schedulePersist();
  return removed;
}

// =========================================================================
// CRM CUSTOMERS (O(1) INDEXED LOOKUP FOR 1,000+ CONCURRENT CHECKOUTS)
// =========================================================================
export async function listCustomers(vendorId: string): Promise<Customer[]> {
  return customersByVendor.get(vendorId) || [];
}

export async function deleteCustomer(vendorId: string, customerId: string): Promise<boolean> {
  const db = getState();
  const idx = db.customers.findIndex((c) => c.vendorId === vendorId && c.id === customerId);
  if (idx === -1) return false;
  const [removed] = db.customers.splice(idx, 1);

  const keys = [
    removed.phone ? `${vendorId}:p:${removed.phone.trim()}` : null,
    removed.email ? `${vendorId}:e:${removed.email.trim().toLowerCase()}` : null,
    `${vendorId}:n:${removed.name.trim().toLowerCase()}`,
  ];
  for (const key of keys) {
    if (key && customerByLookupKey.get(key) === removed) {
      customerByLookupKey.delete(key);
    }
  }

  const list = customersByVendor.get(vendorId);
  if (list) {
    customersByVendor.set(
      vendorId,
      list.filter((c) => c.id !== customerId)
    );
  }

  analyticsCache = null;
  schedulePersist();
  return true;
}

export async function upsertCustomerFromOrder(order: Order): Promise<Customer> {
  const db = getState();
  const normPhone = order.customerPhone?.trim();
  const normEmail = order.customerEmail?.trim().toLowerCase();
  const normName = order.customerName.trim();

  let customer: Customer | undefined =
    (normPhone ? customerByLookupKey.get(`${order.vendorId}:p:${normPhone}`) : undefined) ||
    (normEmail ? customerByLookupKey.get(`${order.vendorId}:e:${normEmail}`) : undefined) ||
    (!normPhone && !normEmail
      ? customerByLookupKey.get(`${order.vendorId}:n:${normName.toLowerCase()}`)
      : undefined);

  if (!customer) {
    customer = {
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
    db.customers.unshift(customer);
    const list = customersByVendor.get(order.vendorId) || [];
    list.push(customer);
    customersByVendor.set(order.vendorId, list);
    indexCustomer(customer);
  } else {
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
    indexCustomer(customer);
  }

  schedulePersist();
  return customer;
}

// =========================================================================
// NOTIFICATIONS & CAMPAIGNS (O(1) INDEXED)
// =========================================================================
export async function listNotificationTemplates(vendorId: string): Promise<NotificationTemplate[]> {
  return templatesByVendor.get(vendorId) || [];
}

export async function updateNotificationTemplate(
  vendorId: string,
  templateId: string,
  updates: { subject?: string; body?: string }
): Promise<NotificationTemplate | null> {
  const db = getState();
  const idx = db.notificationTemplates.findIndex((t) => t.vendorId === vendorId && t.id === templateId);
  if (idx === -1) return null;
  const updated = {
    ...db.notificationTemplates[idx],
    ...(updates.subject !== undefined ? { subject: updates.subject } : {}),
    ...(updates.body !== undefined ? { body: updates.body } : {}),
  };
  db.notificationTemplates[idx] = updated;
  const vList = templatesByVendor.get(vendorId);
  if (vList) {
    const vIdx = vList.findIndex((t) => t.id === templateId);
    if (vIdx !== -1) vList[vIdx] = updated;
  }
  schedulePersist();
  return updated;
}

export async function listNotificationLogs(vendorId: string): Promise<NotificationLog[]> {
  return logsByVendor.get(vendorId) || [];
}

export async function addNotificationLog(log: NotificationLog): Promise<NotificationLog> {
  const db = getState();
  db.notificationLogs.unshift(log);
  if (db.notificationLogs.length > 5000) {
    db.notificationLogs.length = 5000;
  }
  const vList = logsByVendor.get(log.vendorId) || [];
  vList.unshift(log);
  if (vList.length > 200) vList.length = 200;
  logsByVendor.set(log.vendorId, vList);
  schedulePersist();
  return log;
}

export async function listCampaigns(vendorId: string): Promise<Campaign[]> {
  return campaignsByVendor.get(vendorId) || [];
}

export async function addCampaign(campaign: Campaign): Promise<Campaign> {
  getState().campaigns.unshift(campaign);
  const vList = campaignsByVendor.get(campaign.vendorId) || [];
  vList.unshift(campaign);
  campaignsByVendor.set(campaign.vendorId, vList);
  schedulePersist();
  return campaign;
}

// =========================================================================
// PLATFORM & VENDOR CHART ANALYTICS (SINGLE O(N) PASS + SHORT CACHE)
// =========================================================================
function computePlatformAnalytics() {
  const db = getState();
  const revMap = new Map<string, { orders: number; revenue: number }>();

  const buckets = 8;
  const nowMs = Date.now();
  const bucketMs = 3 * 3600_000;
  const windowStart = nowMs - buckets * bucketMs;
  const bucketCounts = new Array<number>(buckets).fill(0);
  const bucketRevs = new Array<number>(buckets).fill(0);

  let totalGmv = 0;

  for (const o of db.orders) {
    if (o.status === 'cancelled') continue;
    totalGmv += o.total;

    const cur = revMap.get(o.vendorId) || { orders: 0, revenue: 0 };
    cur.orders += 1;
    cur.revenue += o.total;
    revMap.set(o.vendorId, cur);

    const t = Date.parse(o.createdAt);
    if (t >= windowStart && t <= nowMs) {
      const idx = Math.min(buckets - 1, Math.max(0, Math.floor((t - windowStart) / bucketMs)));
      bucketCounts[idx] += 1;
      bucketRevs[idx] += o.total;
    }
  }

  let activeVendors = 0;
  let suspendedVendors = 0;
  const revenueByVendor = db.vendors
    .map((v) => {
      if (v.status === 'active') activeVendors += 1;
      else suspendedVendors += 1;
      const stat = revMap.get(v.id) || { orders: 0, revenue: 0 };
      const custCount = (customersByVendor.get(v.id) || []).length;
      return {
        vendorId: v.id,
        name: v.settings.restaurantName,
        slug: v.slug,
        orders: stat.orders,
        revenue: Number(stat.revenue.toFixed(2)),
        customers: custCount,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const hourlySeries: { label: string; orders: number; revenue: number }[] = [];
  for (let i = 0; i < buckets; i++) {
    const end = windowStart + (i + 1) * bucketMs;
    const label = new Date(end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    hourlySeries.push({
      label,
      orders: bucketCounts[i],
      revenue: Number(bucketRevs[i].toFixed(2)),
    });
  }

  return {
    totalVendors: db.vendors.length,
    activeVendors,
    suspendedVendors,
    totalOrders: db.orders.length,
    totalGmv: Number(totalGmv.toFixed(2)),
    totalCustomers: db.customers.length,
    revenueByVendor,
    hourlySeries,
  };
}

export async function getPlatformAnalytics(): Promise<ReturnType<typeof computePlatformAnalytics>> {
  const now = Date.now();
  if (analyticsCache && now - analyticsCache.computedAt < 2000) {
    return analyticsCache.payload;
  }
  const payload = computePlatformAnalytics();
  analyticsCache = { computedAt: now, payload };
  return payload;
}

// =========================================================================
// CUSTOMER REVIEWS & FEEDBACK
// =========================================================================
export function sanitizeReview(review: Review): Review {
  return review;
}

export async function listReviews(vendorId: string): Promise<Review[]> {
  return reviewsByVendor.get(vendorId) || [];
}

export async function getReviewById(reviewId: string): Promise<Review | undefined> {
  return reviewById.get(reviewId);
}

export async function findReviewByOrderId(vendorId: string, orderId: string): Promise<Review | undefined> {
  return (reviewsByVendor.get(vendorId) || []).find((r) => r.orderId === orderId);
}

export async function addReview(review: Review): Promise<Review> {
  getState().reviews.unshift(review);
  reviewById.set(review.id, review);
  const list = reviewsByVendor.get(review.vendorId) || [];
  list.unshift(review);
  reviewsByVendor.set(review.vendorId, list);
  schedulePersist();
  return review;
}

export async function updateReview(
  reviewId: string,
  updater: (r: Review) => Review
): Promise<Review | null> {
  const db = getState();
  const idx = db.reviews.findIndex((r) => r.id === reviewId);
  if (idx === -1) return null;
  const next = updater(db.reviews[idx]);
  db.reviews[idx] = next;
  reviewById.set(reviewId, next);
  const list = reviewsByVendor.get(next.vendorId);
  if (list) {
    const lIdx = list.findIndex((r) => r.id === reviewId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  schedulePersist();
  return next;
}

export async function deleteReview(reviewId: string): Promise<boolean> {
  const db = getState();
  const existing = reviewById.get(reviewId);
  if (!existing) return false;
  db.reviews = db.reviews.filter((r) => r.id !== reviewId);
  reviewById.delete(reviewId);
  const list = reviewsByVendor.get(existing.vendorId);
  if (list) {
    reviewsByVendor.set(
      existing.vendorId,
      list.filter((r) => r.id !== reviewId)
    );
  }
  schedulePersist();
  return true;
}

// =========================================================================
// VENDOR ROLES & STAFF USERS (RBAC)
// =========================================================================
export function sanitizeVendorUser(user: VendorUser): Omit<VendorUser, 'passwordHash'> {
  const { passwordHash: _ph, ...safe } = user;
  return safe;
}

export async function listVendorRoles(vendorId: string): Promise<VendorRole[]> {
  let list = rolesByVendor.get(vendorId);
  if (!list || list.length === 0) {
    // Lazily seed starter roles the first time a vendor opens Users & Roles
    const defaults = defaultVendorRoles(vendorId);
    getState().vendorRoles.push(...defaults);
    list = [];
    for (const role of defaults) {
      roleById.set(role.id, role);
      list.push(role);
    }
    rolesByVendor.set(vendorId, list);
    schedulePersist();
  }
  return list;
}

export async function getVendorRoleById(roleId: string): Promise<VendorRole | undefined> {
  return roleById.get(roleId);
}

export async function addVendorRole(role: VendorRole): Promise<VendorRole> {
  getState().vendorRoles.push(role);
  roleById.set(role.id, role);
  const list = rolesByVendor.get(role.vendorId) || [];
  list.push(role);
  rolesByVendor.set(role.vendorId, list);
  schedulePersist();
  return role;
}

export async function updateVendorRole(
  roleId: string,
  updater: (r: VendorRole) => VendorRole
): Promise<VendorRole | null> {
  const db = getState();
  const idx = db.vendorRoles.findIndex((r) => r.id === roleId);
  if (idx === -1) return null;
  const next = updater(db.vendorRoles[idx]);
  db.vendorRoles[idx] = next;
  roleById.set(roleId, next);
  const list = rolesByVendor.get(next.vendorId);
  if (list) {
    const lIdx = list.findIndex((r) => r.id === roleId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  schedulePersist();
  return next;
}

export async function deleteVendorRole(roleId: string): Promise<boolean> {
  const db = getState();
  const existing = roleById.get(roleId);
  if (!existing) return false;
  db.vendorRoles = db.vendorRoles.filter((r) => r.id !== roleId);
  roleById.delete(roleId);
  const list = rolesByVendor.get(existing.vendorId);
  if (list) {
    rolesByVendor.set(
      existing.vendorId,
      list.filter((r) => r.id !== roleId)
    );
  }
  schedulePersist();
  return true;
}

export async function listVendorUsers(vendorId: string): Promise<VendorUser[]> {
  return usersByVendor.get(vendorId) || [];
}

export async function getVendorUserById(userId: string): Promise<VendorUser | undefined> {
  return vendorUserById.get(userId);
}

export async function findVendorUserByCredential(identifier: string): Promise<VendorUser | undefined> {
  const key = identifier.trim().toLowerCase();
  return vendorUserCredential.get(`u:${key}`) || vendorUserCredential.get(`e:${key}`);
}

export async function addVendorUser(user: VendorUser): Promise<VendorUser> {
  const db = getState();
  db.vendorUsers.push(user);
  vendorUserById.set(user.id, user);
  if (user.username) vendorUserCredential.set(`u:${user.username.trim().toLowerCase()}`, user);
  if (user.email) vendorUserCredential.set(`e:${user.email.trim().toLowerCase()}`, user);
  const list = usersByVendor.get(user.vendorId) || [];
  list.push(user);
  usersByVendor.set(user.vendorId, list);
  schedulePersist();
  return user;
}

export async function updateVendorUser(
  userId: string,
  updater: (u: VendorUser) => VendorUser
): Promise<VendorUser | null> {
  const db = getState();
  const idx = db.vendorUsers.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  const prev = db.vendorUsers[idx];
  const prevUserKey = prev.username?.trim().toLowerCase();
  const prevEmailKey = prev.email?.trim().toLowerCase();
  const next = updater(prev);
  db.vendorUsers[idx] = next;
  vendorUserById.set(userId, next);
  if (prevUserKey && prevUserKey !== next.username?.trim().toLowerCase()) {
    vendorUserCredential.delete(`u:${prevUserKey}`);
  }
  if (prevEmailKey && prevEmailKey !== next.email?.trim().toLowerCase()) {
    vendorUserCredential.delete(`e:${prevEmailKey}`);
  }
  if (next.username) vendorUserCredential.set(`u:${next.username.trim().toLowerCase()}`, next);
  if (next.email) vendorUserCredential.set(`e:${next.email.trim().toLowerCase()}`, next);
  const list = usersByVendor.get(next.vendorId);
  if (list) {
    const lIdx = list.findIndex((u) => u.id === userId);
    if (lIdx !== -1) list[lIdx] = next;
  }
  schedulePersist();
  return next;
}

export async function deleteVendorUser(userId: string): Promise<boolean> {
  const db = getState();
  const existing = vendorUserById.get(userId);
  if (!existing) return false;
  db.vendorUsers = db.vendorUsers.filter((u) => u.id !== userId);
  vendorUserById.delete(userId);
  if (existing.username) vendorUserCredential.delete(`u:${existing.username.trim().toLowerCase()}`);
  if (existing.email) vendorUserCredential.delete(`e:${existing.email.trim().toLowerCase()}`);
  const list = usersByVendor.get(existing.vendorId);
  if (list) {
    usersByVendor.set(
      existing.vendorId,
      list.filter((u) => u.id !== userId)
    );
  }
  schedulePersist();
  return true;
}

// True when every permission in `requested` is also granted in `granted`.
// Used to stop non-owner staff from escalating privileges beyond their own role.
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
