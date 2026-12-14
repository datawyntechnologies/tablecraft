/**
 * Table Craft — shared migration core.
 *
 * Pure functions shared by migrate.js (initial migration) and syncDelta.js
 * (incremental sync incl. deletes). Contains ALL payload->document
 * transformation logic so both scripts produce byte-identical documents.
 */

const lower = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

export function slugifyCategory(name) {
  return lower(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'uncategorized';
}

export function toPaise(rupees) {
  const n = Number(rupees);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Domain object {id, ...} -> mongo doc {_id, ...}; adds vendorId if missing. */
export function toDoc(obj, { vendorId, extra = {} } = {}) {
  const { id, _id, ...rest } = obj || {};
  const docId = id ?? _id;
  const out = { ...rest, ...extra };
  if (docId != null) out._id = String(docId);
  if (vendorId && out.vendorId == null) out.vendorId = vendorId;
  return out;
}

/** Recursively drop undefined values so they don't serialize as null. */
export function stripUndef(v) {
  if (Array.isArray(v)) return v.map(stripUndef);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) continue;
      out[k] = stripUndef(val);
    }
    return out;
  }
  return v;
}

/** Bulk upsert-or-replace by _id (idempotent). Returns bulkWrite result. */
export async function upsertMany(col, docs) {
  if (!docs.length) return { upsertedCount: 0, matchedCount: 0, modifiedCount: 0 };
  const ops = docs.map((d) => ({
    replaceOne: { filter: { _id: d._id }, replacement: stripUndef(d), upsert: true },
  }));
  return col.bulkWrite(ops, { ordered: false });
}

// ---------------------------------------------------------------------------
// Default system roles (JS port of server/seed.ts defaultVendorRoles)
// ---------------------------------------------------------------------------
const CRUD = ['view', 'create', 'edit', 'delete'];
const VIEW_EDIT = ['view', 'edit'];
const VIEW_CREATE_EDIT = ['view', 'create', 'edit'];
const ORDERS_FULL = ['view', 'create', 'edit', 'update_status', 'delete'];

export function defaultSystemRoles(vendorId, now) {
  const mk = (suffix, name, permissions) => ({
    _id: `role-${vendorId}-${suffix}`,
    vendorId,
    name,
    isSystem: true,
    permissions,
    createdAt: now,
    updatedAt: now,
  });
  return [
    mk('manager', 'Manager', {
      dashboard: ['view'], orders: ORDERS_FULL, menu: CRUD, categories: CRUD,
      tables_qr: CRUD, pos: ['view', 'create', 'edit', 'delete'], crm: CRUD,
      reviews: ['view', 'approve', 'hide', 'reply', 'delete'], offers: CRUD,
      analytics: ['view', 'export'], settings: VIEW_EDIT,
    }),
    mk('cashier', 'Cashier', {
      dashboard: ['view'], orders: ['view', 'create', 'update_status'],
      pos: VIEW_CREATE_EDIT, crm: ['view', 'create', 'edit'],
      reviews: ['view'], analytics: ['view'],
    }),
    mk('kitchen', 'Kitchen Staff', {
      dashboard: ['view'], orders: ['view', 'update_status'], menu: ['view'],
    }),
  ];
}

/**
 * Compute ALL target-collection documents from a payload.
 * Returns { docs: Map<collectionName, doc[]>, warnings: string[],
 *           orphans: {billsToOrders, reviewsToOrders, logsToOrders} }.
 * Pure — no DB access. `now` is an ISO string used for seeded/default fields.
 */
export function computeMigrationDocs(payload, now = new Date().toISOString()) {
  const warnings = [];
  const orphans = { billsToOrders: [], reviewsToOrders: [], logsToOrders: [] };
  const docs = new Map();
  const set = (name, arr) => docs.set(name, arr || []);
  const warn = (m) => { warnings.push(m); };

  const vendors = payload.vendors || [];
  const vendorIds = new Set(vendors.map((v) => v.id));

  // Sanity: embedded arrays referencing unknown vendors.
  for (const arr of ['tables', 'menuItems', 'orders', 'bills', 'customers',
    'notificationTemplates', 'notificationLogs', 'reviews', 'campaigns',
    'vendorRoles', 'vendorUsers']) {
    for (const d of payload[arr] || []) {
      if (d.vendorId && !vendorIds.has(d.vendorId)) {
        warn(`${arr}: doc ${d.id || d._id} references unknown vendorId ${d.vendorId}`);
      }
    }
  }

  // 1. platformsettings
  set('platformsettings', [{ _id: 'primary', key: 'primary', settings: payload.platformSettings || {} }]);

  // 2. vendors (passwordHash stripped -> canonical users doc)
  set('vendors', vendors.map((v) => {
    const { passwordHash, ...rest } = v;
    return { ...rest, _id: v.id };
  }));

  // 3. users — superAdmins + vendorUsers + vendor owners
  const userDocs = [];
  (payload.superAdmins || []).forEach((a, i) => {
    if (!a.passwordHash) { warn(`superAdmin ${a.id} has no passwordHash — skipped`); return; }
    userDocs.push({
      _id: a.id, scope: 'platform', role: 'super_admin',
      name: a.name, username: a.username, email: a.email,
      usernameKey: lower(a.username), emailKey: lower(a.email),
      passwordHash: a.passwordHash, active: a.active !== false,
      ord: i, createdAt: a.createdAt || now, updatedAt: a.updatedAt || now,
    });
  });
  (payload.vendorUsers || []).forEach((u, i) => {
    if (!vendorIds.has(u.vendorId)) { warn(`vendorUser ${u.id} skipped — unknown vendor ${u.vendorId}`); return; }
    if (!u.passwordHash) { warn(`vendorUser ${u.id} has no passwordHash — skipped`); return; }
    userDocs.push({
      _id: u.id, scope: 'vendor', vendorId: u.vendorId, role: 'staff',
      roleId: u.roleId, name: u.name, username: u.username, email: u.email,
      usernameKey: lower(u.username), emailKey: lower(u.email),
      passwordHash: u.passwordHash, active: u.active !== false,
      ord: i, createdAt: u.createdAt || now, updatedAt: u.updatedAt || now,
    });
  });
  for (const v of vendors) {
    if (!v.passwordHash) { warn(`vendor ${v.id} has no passwordHash — owner user skipped`); continue; }
    userDocs.push({
      _id: `usr-${v.id}`, scope: 'vendor', vendorId: v.id, role: 'vendor_owner',
      name: v.settings?.restaurantName || v.slug, username: v.loginUsername, email: v.loginEmail,
      usernameKey: lower(v.loginUsername), emailKey: lower(v.loginEmail),
      passwordHash: v.passwordHash, active: v.status !== 'suspended',
      ord: 0, createdAt: v.createdAt || now, updatedAt: v.updatedAt || now,
    });
  }
  set('users', userDocs);

  // 4. roles (+ ensure deterministic system roles per vendor)
  const roleDocs = (payload.vendorRoles || []).map((r, i) => ({
    ...toDoc(r, { vendorId: r.vendorId, extra: { ord: i } }),
    _id: r.id,
  }));
  const existingRoleIds = new Set(roleDocs.map((r) => r._id));
  for (const v of vendors) {
    for (const sr of defaultSystemRoles(v.id, now)) {
      if (!existingRoleIds.has(sr._id)) {
        roleDocs.push(sr);
        warn(`vendor ${v.id}: missing system role ${sr._id} — seeded default`);
      }
    }
  }
  set('roles', roleDocs);

  // 5. tables / menuCategories / menuItems
  set('tables', (payload.tables || []).map((t, i) =>
    toDoc(t, { vendorId: t.vendorId, extra: { ord: i } })
  ));

  const catMap = new Map();
  const menuItemDocs = (payload.menuItems || []).map((m, i) => {
    const normalized = lower(m.category);
    const key = `${m.vendorId}|${normalized}`;
    if (normalized && !catMap.has(key)) {
      catMap.set(key, {
        _id: `cat-${m.vendorId}-${slugifyCategory(m.category)}`,
        vendorId: m.vendorId,
        name: m.category,
        normalizedName: normalized,
        displayOrder: null,
        createdAt: m.createdAt || now,
      });
    }
    const catDoc = catMap.get(key);
    return toDoc(m, {
      vendorId: m.vendorId,
      extra: { ord: i, categoryId: catDoc?._id },
    });
  });
  for (const v of vendors) {
    const used = new Set((payload.menuItems || []).filter((m) => m.vendorId === v.id).map((m) => lower(m.category)));
    for (const c of v.settings?.menuCategories || []) {
      if (c && !used.has(lower(c))) {
        warn(`vendor ${v.id}: settings.menuCategories entry "${c}" has no menu items (kept in vendor settings only)`);
      }
    }
  }
  set('menuCategories', [...catMap.values()]);
  set('menuItems', menuItemDocs);

  // 6. orders / bills
  const orderDocs = (payload.orders || []).map((o) => toDoc(o));
  const billDocs = (payload.bills || []).map((b) => toDoc(b));
  set('orders', orderDocs);
  set('bills', billDocs);

  // 7. payments — derived, one doc per tender
  const paymentDocs = [];
  const orderIds = new Set(orderDocs.map((o) => o._id));
  for (const b of billDocs) {
    const base = {
      vendorId: b.vendorId,
      billId: b._id,
      orderId: b.orderIds?.[0],
      currency: 'INR',
      status: 'settled',
      gateway: b.paymentGateway,
      transactionId: b.paymentTransactionId,
      last4: b.paymentLast4,
      createdAt: b.createdAt,
      updatedAt: b.createdAt,
      sourceBillId: b._id,
    };
    const split = b.splitDetails;
    const tenders = [];
    if (b.paymentMode === 'split' && split && typeof split === 'object') {
      for (const method of ['cash', 'upi', 'card']) {
        const amt = Number(split[method]) || 0;
        if (amt > 0) tenders.push({ method, amount: amt });
      }
      if (!tenders.length) tenders.push({ method: 'cash', amount: b.total });
    } else {
      tenders.push({ method: b.paymentMode || 'cash', amount: b.total });
    }
    for (const t of tenders) {
      const paise = toPaise(t.amount);
      if (paise === null || paise <= 0) continue;
      paymentDocs.push({
        ...base,
        _id: `pay-${b._id}-${t.method}`,
        method: t.method,
        splitDetails: b.paymentMode === 'split' ? split : undefined,
        amountPaise: paise,
        amount: Number(t.amount.toFixed(2)),
        idempotencyKey: `mig-bill-${b._id}-${t.method}`,
      });
    }
  }
  const billedOrderIds = new Set(billDocs.flatMap((b) => b.orderIds || []));
  for (const o of orderDocs) {
    if (o.paymentStatus !== 'paid' || billedOrderIds.has(o._id)) continue;
    const paise = toPaise(o.total);
    if (paise === null || paise <= 0) continue;
    paymentDocs.push({
      _id: `pay-order-${o._id}`,
      vendorId: o.vendorId,
      orderId: o._id,
      method: o.paymentMode === 'split' ? 'cash' : o.paymentMode || 'cash',
      splitDetails: o.splitDetails,
      amountPaise: paise,
      amount: Number(Number(o.total).toFixed(2)),
      currency: 'INR',
      status: 'settled',
      gateway: o.paymentGateway,
      transactionId: o.paymentTransactionId,
      last4: o.paymentLast4,
      idempotencyKey: `mig-order-${o._id}`,
      createdAt: o.paymentVerifiedAt || o.updatedAt || o.createdAt,
      updatedAt: o.paymentVerifiedAt || o.updatedAt || o.createdAt,
    });
  }
  set('payments', paymentDocs);

  // 8. customers / reviews / campaigns / notificationtemplates / notificationLogs
  const customerDocs = (payload.customers || []).map((c) => toDoc(c));
  const reviewDocs = (payload.reviews || []).map((r) => toDoc(r));
  const campaignDocs = (payload.campaigns || []).map((c) => toDoc(c));
  const templateDocs = (payload.notificationTemplates || []).map((t) => toDoc(t));
  const logDocs = (payload.notificationLogs || []).map((l) => toDoc(l));

  for (const b of billDocs) {
    for (const oid of b.orderIds || []) {
      if (!orderIds.has(oid)) orphans.billsToOrders.push({ billId: b._id, orderId: oid });
    }
  }
  for (const oid of new Set(reviewDocs.map((r) => r.orderId).filter(Boolean))) {
    if (!orderIds.has(oid)) orphans.reviewsToOrders.push({ orderId: oid });
  }
  for (const oid of new Set(logDocs.map((l) => l.orderId).filter(Boolean))) {
    if (!orderIds.has(oid)) orphans.logsToOrders.push({ orderId: oid });
  }

  set('customers', customerDocs);
  set('reviews', reviewDocs);
  set('campaigns', campaignDocs);
  set('notificationTemplates', templateDocs);
  set('notificationLogs', logDocs);

  return { docs, warnings, orphans, vendorIds };
}
