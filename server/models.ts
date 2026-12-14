import mongoose, { Schema, type Document } from 'mongoose';

/**
 * Collection-based schemas for the restructured Table Craft database.
 *
 * Conventions:
 *  - `_id` preserves existing string IDs (v-…, ord-…, bill-…, cust-…, …).
 *  - Domain timestamps remain ISO-8601 strings (Phase 1 API compatibility).
 *  - Money: rupee floats on historical orders/bills/menuItems (unchanged
 *    contract); integer paise on payments.amountPaise.
 *  - Internal/system collections (realtimeevents, paymentintents) use Date
 *    timestamps where TTL indexes require them.
 */

const str = { type: String };
const isoString = { type: String };
const money = { type: Number };

function model<T>(name: string, schema: Schema, collection: string) {
  return (mongoose.models[name] as mongoose.Model<T>) || mongoose.model<T>(name, schema, collection);
}

// =========================================================================
// PLATFORM
// =========================================================================
const PlatformSettingsSchema = new Schema(
  {
    key: { type: String, unique: true, required: true, default: 'primary' },
    settings: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: false, versionKey: false }
);
export const PlatformSettingsModel = model('PlatformSettings', PlatformSettingsSchema, 'platformsettings');

// =========================================================================
// VENDORS
// =========================================================================
const VendorSchema = new Schema(
  {
    _id: str,
    slug: { type: String, required: true },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    // Identifiers kept for display/admin UI; the password credential lives
    // canonically on the users collection (role:'vendor_owner').
    loginEmail: str,
    loginUsername: str,
    entitlements: { type: Schema.Types.Mixed, required: true },
    settings: { type: Schema.Types.Mixed, required: true },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
VendorSchema.index({ slug: 1 }, { unique: true });
VendorSchema.index({ status: 1 });
export const VendorModel = model('Vendor', VendorSchema, 'vendors');

// =========================================================================
// USERS (platform super admins + vendor owners + vendor staff)
// =========================================================================
const UserSchema = new Schema(
  {
    _id: str,
    scope: { type: String, enum: ['platform', 'vendor'], required: true },
    vendorId: str, // required when scope='vendor'
    role: { type: String, enum: ['super_admin', 'vendor_owner', 'staff'], required: true },
    roleId: str, // staff -> roles._id
    name: { type: String, required: true },
    username: str,
    usernameKey: str, // lowercase credential lookup key
    email: str,
    emailKey: str,
    passwordHash: { type: String, required: true },
    active: { type: Boolean, default: true },
    ord: { type: Number }, // preserves original array order for display
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
// Login identifiers are globally unique within each scope (platform admins
// have their own login endpoint; all vendor-side credentials share one
// namespace, matching the original in-memory credential maps).
UserSchema.index(
  { scope: 1, usernameKey: 1 },
  { unique: true, partialFilterExpression: { usernameKey: { $type: 'string' } } }
);
UserSchema.index(
  { scope: 1, emailKey: 1 },
  { unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } }
);
UserSchema.index({ vendorId: 1, role: 1 });
UserSchema.index({ vendorId: 1, roleId: 1 });
export const UserModel = model('User', UserSchema, 'users');

// =========================================================================
// ROLES (vendor RBAC)
// =========================================================================
const RoleSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    name: { type: String, required: true },
    permissions: { type: Schema.Types.Mixed, required: true },
    isSystem: { type: Boolean, default: false },
    ord: { type: Number }, // preserves original array order for display
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
RoleSchema.index({ vendorId: 1, name: 1 }, { unique: true });
export const RoleModel = model('Role', RoleSchema, 'roles');

// =========================================================================
// RESTAURANT: TABLES / CATEGORIES / MENU
// =========================================================================
const TableSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    number: { type: String, required: true },
    label: str,
    capacity: Number,
    zone: str,
    status: { type: String, enum: ['vacant', 'occupied'], default: 'vacant' },
    activeOrderIds: { type: [String], default: [] },
    ord: { type: Number }, // preserves original array order for display
  },
  { timestamps: false, versionKey: false }
);
TableSchema.index({ vendorId: 1, number: 1 }, { unique: true });
TableSchema.index({ vendorId: 1, status: 1 });
export const TableModel = model('DiningTable', TableSchema, 'tables');

const MenuCategorySchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    name: { type: String, required: true }, // original display casing
    normalizedName: { type: String, required: true },
    displayOrder: { type: Number, default: null }, // null = not ordered (manual review)
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
MenuCategorySchema.index({ vendorId: 1, normalizedName: 1 }, { unique: true });
export const MenuCategoryModel = model('MenuCategory', MenuCategorySchema, 'menuCategories');

const MenuItemSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    name: { type: String, required: true },
    description: str,
    category: str, // retained string for backward compatibility
    categoryId: str, // -> menuCategories._id (new references)
    price: money,
    dietary: str,
    dietaryTags: { type: [String], default: undefined },
    imageUrl: str,
    available: { type: Boolean, default: true },
    prepTimeMins: Number,
    modifiers: { type: [Schema.Types.Mixed], default: [] },
    rating: Number,
    review: str,
    badge: str,
    ord: { type: Number }, // preserves original array order for display
  },
  { timestamps: false, versionKey: false }
);
MenuItemSchema.index({ vendorId: 1, categoryId: 1, available: 1 });
MenuItemSchema.index({ vendorId: 1, name: 1 });
export const MenuItemModel = model('MenuItem', MenuItemSchema, 'menuItems');

// =========================================================================
// ORDERS & BILLS (historical rupee values preserved verbatim)
// =========================================================================
const OrderItemSchema = new Schema(
  {
    menuItemId: str,
    name: { type: String, required: true },
    qty: { type: Number, required: true },
    unitPrice: money,
    modifiers: { type: [Schema.Types.Mixed], default: [] },
    lineTotal: money,
    notes: str,
  },
  { _id: false }
);

const OrderSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    orderNumber: { type: String, required: true },
    source: { type: String, enum: ['qr', 'pos_walkin', 'pos_table'] },
    orderType: { type: String, enum: ['dine_in', 'takeaway', 'delivery'] },
    tableId: str,
    tableNumber: str,
    deliveryAddress: str,
    deliveryFee: money,
    customerName: { type: String, required: true },
    customerPhone: str,
    customerEmail: str,
    items: { type: [OrderItemSchema], default: [] },
    subtotal: money,
    taxPercentage: Number,
    taxAmount: money,
    discountAmount: money,
    promoCode: str,
    total: money,
    status: { type: String, enum: ['placed', 'preparing', 'ready', 'completed', 'cancelled'] },
    cancelledBy: { type: String, enum: ['customer', 'vendor'] },
    cancelReason: str,
    paymentStatus: { type: String, enum: ['unpaid', 'paid'] },
    paymentMode: { type: String, enum: ['cash', 'upi', 'card', 'split'] },
    paymentGateway: str,
    paymentTransactionId: str,
    paymentLast4: str,
    paymentVerifiedAt: isoString,
    splitDetails: { type: Schema.Types.Mixed },
    billId: str,
    rating: Number,
    review: str,
    ratedAt: isoString,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
OrderSchema.index({ vendorId: 1, orderNumber: 1 }, { unique: true });
OrderSchema.index({ vendorId: 1, createdAt: -1 });
OrderSchema.index({ vendorId: 1, status: 1, createdAt: -1 });
OrderSchema.index({ vendorId: 1, paymentStatus: 1 });
OrderSchema.index({ paymentTransactionId: 1 }, { sparse: true });
export const OrderModel = model('Order', OrderSchema, 'orders');

const BillSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    billNumber: { type: String, required: true },
    orderType: { type: String, enum: ['dine_in', 'takeaway', 'delivery'] },
    tableId: str,
    tableNumber: str,
    deliveryAddress: str,
    deliveryFee: money,
    orderIds: { type: [String], default: [] }, // may reference historically deleted orders
    customerName: { type: String, required: true },
    customerPhone: str,
    customerEmail: str,
    items: { type: [OrderItemSchema], default: [] },
    subtotal: money,
    discountAmount: money,
    taxPercentage: Number,
    taxAmount: money,
    total: money,
    paymentMode: { type: String, enum: ['cash', 'upi', 'card', 'split'] },
    paymentGateway: str,
    paymentTransactionId: str,
    paymentLast4: str,
    splitDetails: { type: Schema.Types.Mixed },
    vendorSnapshot: { type: Schema.Types.Mixed, required: true },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
BillSchema.index({ vendorId: 1, billNumber: 1 }, { unique: true });
BillSchema.index({ vendorId: 1, createdAt: -1 });
BillSchema.index({ vendorId: 1, orderIds: 1 });
export const BillModel = model('Bill', BillSchema, 'bills');

// =========================================================================
// PAYMENTS (one doc per tender/transaction; integer paise authoritative)
// =========================================================================
const PaymentSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    billId: str,
    orderId: str,
    method: { type: String, enum: ['cash', 'upi', 'card', 'split', 'gateway'], required: true },
    splitDetails: { type: Schema.Types.Mixed }, // per-tender breakdown for split bills
    amountPaise: { type: Number, required: true }, // integer paise — authoritative
    amount: { type: Number, required: true }, // rupee mirror for API convenience
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['pending', 'settled', 'failed', 'refunded', 'partially_refunded'],
      default: 'settled',
    },
    transactionId: str,
    gateway: str,
    last4: str,
    idempotencyKey: { type: String, required: true },
    sourceBillId: str, // migration provenance
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
PaymentSchema.index({ vendorId: 1, idempotencyKey: 1 }, { unique: true });
PaymentSchema.index({ vendorId: 1, billId: 1 });
PaymentSchema.index(
  { vendorId: 1, transactionId: 1 },
  { unique: true, partialFilterExpression: { transactionId: { $type: 'string' } } }
);
PaymentSchema.index({ vendorId: 1, createdAt: -1 });
export const PaymentModel = model('Payment', PaymentSchema, 'payments');

// =========================================================================
// PAYMENT INTENTS (persisted — survives restarts & serverless instances)
// =========================================================================
const PaymentIntentSchema = new Schema(
  {
    _id: str, // intentId
    vendorId: { type: String, required: true },
    vendorSlug: str,
    provider: { type: String, enum: ['razorpay', 'stripe', 'built_in'], required: true },
    paymentMethod: { type: String, enum: ['upi', 'card'], required: true },
    amountMinor: { type: Number, required: true },
    currencyCode: { type: String, required: true },
    draft: { type: Schema.Types.Mixed, required: true },
    razorpayOrderId: str,
    stripePaymentIntentId: str,
    upiId: str,
    status: { type: String, enum: ['pending', 'processing', 'consumed'], default: 'pending' },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    consumedAt: Date,
  },
  { timestamps: false, versionKey: false }
);
// Keep docs for 24h after expiry for audit/debugging, then auto-delete.
PaymentIntentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });
PaymentIntentSchema.index({ vendorId: 1, status: 1 });
export const PaymentIntentModel = model('PaymentIntent', PaymentIntentSchema, 'paymentIntents');

// =========================================================================
// CUSTOMERS / REVIEWS / MARKETING / NOTIFICATIONS
// =========================================================================
const CustomerSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    name: { type: String, required: true },
    phone: str,
    email: str,
    visitCount: { type: Number, default: 0 },
    totalSpend: { type: Number, default: 0 }, // rupees (Phase 1)
    lastVisitAt: isoString,
    favoriteDishes: { type: Schema.Types.Mixed, default: {} },
    tags: { type: [String], default: [] },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
CustomerSchema.index({ vendorId: 1, phone: 1 }, { sparse: true });
CustomerSchema.index({ vendorId: 1, email: 1 }, { sparse: true });
CustomerSchema.index({ vendorId: 1, totalSpend: -1 });
export const CustomerModel = model('Customer', CustomerSchema, 'customers');

const ReviewSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    orderId: str, // informational; may reference a deleted order
    customerName: { type: String, required: true },
    customerPhone: str,
    customerEmail: str,
    rating: { type: Number, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: ['pending', 'published', 'hidden'], default: 'pending' },
    vendorReply: str,
    repliedAt: isoString,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
ReviewSchema.index({ vendorId: 1, status: 1, createdAt: -1 });
ReviewSchema.index(
  { vendorId: 1, orderId: 1 },
  { unique: true, partialFilterExpression: { orderId: { $exists: true, $type: 'string' } } }
);
export const ReviewModel = model('Review', ReviewSchema, 'reviews');

const CampaignSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    title: { type: String, required: true },
    channel: { type: String, enum: ['whatsapp', 'email'], required: true },
    targetTag: { type: String, enum: ['all', 'VIP', 'Repeat', 'New'] },
    subject: str,
    message: { type: String, required: true },
    sentCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
CampaignSchema.index({ vendorId: 1, createdAt: -1 });
export const CampaignModel = model('Campaign', CampaignSchema, 'campaigns');

const NotificationTemplateSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    key: {
      type: String,
      enum: ['order_confirmation', 'status_update', 'digital_invoice', 'promo_campaign'],
      required: true,
    },
    name: { type: String, required: true },
    channel: { type: String, enum: ['whatsapp', 'email'], required: true },
    subject: str,
    body: { type: String, required: true },
  },
  { timestamps: false, versionKey: false }
);
NotificationTemplateSchema.index({ vendorId: 1, key: 1, channel: 1 });
export const NotificationTemplateModel = model(
  'NotificationTemplate',
  NotificationTemplateSchema,
  'notificationTemplates'
);

const NotificationLogSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    orderId: str,
    campaignId: str,
    channel: { type: String, enum: ['whatsapp', 'email'], required: true },
    recipient: { type: String, required: true },
    subject: str,
    templateName: { type: String, required: true },
    messagePreview: { type: String, required: true },
    status: {
      type: String,
      enum: ['sent', 'skipped_admin_disabled', 'skipped_vendor_disabled', 'failed'],
      required: true,
    },
    reason: str,
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
NotificationLogSchema.index({ vendorId: 1, createdAt: -1 });
NotificationLogSchema.index({ vendorId: 1, channel: 1, status: 1 });
NotificationLogSchema.index({ vendorId: 1, orderId: 1 }, { sparse: true });
export const NotificationLogModel = model('NotificationLog', NotificationLogSchema, 'notificationLogs');

// =========================================================================
// AUDIT LOGS / SUBSCRIPTIONS (new collections, initially empty)
// =========================================================================
const AuditLogSchema = new Schema(
  {
    _id: str,
    vendorId: str,
    actorId: str,
    actorRole: { type: String, enum: ['super_admin', 'vendor_owner', 'staff', 'system'] },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: str,
    meta: { type: Schema.Types.Mixed },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
AuditLogSchema.index({ vendorId: 1, createdAt: -1 });
AuditLogSchema.index({ entity: 1, entityId: 1 });
export const AuditLogModel = model('AuditLog', AuditLogSchema, 'auditLogs');

const SubscriptionPlanSchema = new Schema(
  {
    _id: str,
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    priceInr: { type: Number, required: true },
    features: { type: Schema.Types.Mixed, default: {} },
    active: { type: Boolean, default: true },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
export const SubscriptionPlanModel = model('SubscriptionPlan', SubscriptionPlanSchema, 'subscriptionPlans');

const SubscriptionSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    planId: str,
    status: { type: String, enum: ['trialing', 'active', 'past_due', 'cancelled'], default: 'active' },
    currentPeriodStart: isoString,
    currentPeriodEnd: isoString,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SubscriptionSchema.index({ vendorId: 1, status: 1 });
export const SubscriptionModel = model('Subscription', SubscriptionSchema, 'subscriptions');

// =========================================================================
// REALTIME EVENTS (temporary polling buffer — 15-minute TTL preserved)
// =========================================================================
const RealtimeEventSchema = new Schema(
  {
    rooms: { type: [String], required: true },
    type: { type: String, required: true },
    vendorId: str,
    orderId: str,
    payload: { type: Schema.Types.Mixed },
    createdAt: { type: Date, default: Date.now, expires: 900 },
  },
  { timestamps: false, versionKey: false }
);
RealtimeEventSchema.index({ vendorId: 1, createdAt: -1 });
RealtimeEventSchema.index({ rooms: 1, createdAt: 1 });
export const RealtimeEventModel = model('RealtimeEvent', RealtimeEventSchema, 'realtimeevents');

// =========================================================================
// ATOMIC COUNTERS (orderNumber / billNumber sequences per vendor)
// =========================================================================
const CounterSchema = new Schema(
  {
    _id: str, // `${vendorId}:${kind}`
    vendorId: { type: String, required: true },
    kind: { type: String, enum: ['order', 'bill'], required: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: false, versionKey: false }
);
export const CounterModel = model('Counter', CounterSchema, 'counters');

// =========================================================================
// MIGRATION STATE (checkpoints for migration scripts)
// =========================================================================
const MigrationStateSchema = new Schema(
  {
    _id: str, // phase name
    status: { type: String, enum: ['running', 'completed', 'failed'], default: 'running' },
    stats: { type: Schema.Types.Mixed, default: {} },
    errors: { type: [Schema.Types.Mixed], default: [] },
    startedAt: isoString,
    finishedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
export const MigrationStateModel = model('MigrationState', MigrationStateSchema, 'migrationstate');

export type AnyModel = mongoose.Model<unknown>;
