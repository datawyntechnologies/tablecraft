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

// Unpublished login-branding drafts. Kept OUTSIDE vendor/platform settings
// documents so drafts can never leak through public storefront payloads or
// realtime broadcasts — only the authenticated owner/admin endpoints read them.
const LoginBrandingDraftSchema = new Schema(
  {
    key: { type: String, unique: true, required: true }, // 'platform' | 'vendor:<vendorId>'
    scope: { type: String, enum: ['platform', 'vendor'], required: true },
    vendorId: str,
    draft: { type: Schema.Types.Mixed, required: true },
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
export const LoginBrandingDraftModel = model(
  'LoginBrandingDraft',
  LoginBrandingDraftSchema,
  'loginbrandingdrafts'
);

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
    requiresSubscription: { type: Boolean, default: false },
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
    // Dining-session id for the current occupancy epoch. Set when the table
    // flips vacant -> occupied, cleared when it returns to vacant, so a later
    // visit never inherits a closed session.
    activeSessionId: str,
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
    productType: { type: String, enum: ['single', 'combo'], default: 'single' },
    availabilityType: { type: String, enum: ['common', 'combo_only'], default: 'common' },
    comboItems: { type: [Schema.Types.Mixed], default: [] }, // ComboComponent[] {menuItemId, qty}
    ord: { type: Number }, // preserves original array order for display
  },
  { timestamps: false, versionKey: false }
);
MenuItemSchema.index({ vendorId: 1, categoryId: 1, available: 1 });
MenuItemSchema.index({ vendorId: 1, name: 1 });
MenuItemSchema.index({ vendorId: 1, productType: 1 });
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
    isCombo: { type: Boolean },
    comboItems: { type: [Schema.Types.Mixed], default: undefined }, // OrderComboComponent[] snapshot
    comboOriginalTotal: money,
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
    // QR-menu customer continuity: links the order to the persistent customer
    // session (browser) and the table's current dining session. Optional —
    // pre-existing orders simply lack them.
    customerSessionId: str,
    diningSessionId: str,
    // SHA-256 hash of the per-order tracking token. The raw token is returned
    // once at checkout and never persisted, enabling secure cross-device
    // order recovery via /api/public/orders/track/:token.
    trackTokenHash: str,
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
OrderSchema.index({ vendorId: 1, customerSessionId: 1, createdAt: -1 }, { sparse: true });
OrderSchema.index({ trackTokenHash: 1 }, { unique: true, sparse: true });
export const OrderModel = model('Order', OrderSchema, 'orders');

// =========================================================================
// CUSTOMER SESSIONS (QR-menu guest continuity)
// One doc per browser/customer session per vendor. Only the SHA-256 hash of
// the bearer token is stored — the raw token lives solely in the customer's
// browser (localStorage + optional HttpOnly cookie). `expiresAt` is a Date so
// a TTL index can garbage-collect dead sessions; orders are unaffected by
// session expiry because they reference the session by id, not the token.
// =========================================================================
const CustomerSessionSchema = new Schema(
  {
    _id: str, // csess-…
    vendorId: { type: String, required: true },
    tokenHash: { type: String, required: true },
    createdAt: isoString,
    lastSeenAt: isoString,
    expiresAt: { type: Date, required: true },
    revokedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
CustomerSessionSchema.index({ tokenHash: 1 }, { unique: true });
CustomerSessionSchema.index({ vendorId: 1, lastSeenAt: -1 });
CustomerSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const CustomerSessionModel = model('CustomerSession', CustomerSessionSchema, 'customerSessions');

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
ReviewSchema.index({ vendorId: 1, createdAt: -1 });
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
    description: str,
    badge: str,
    ctaText: str,
    recommended: { type: Boolean, default: false },
    currency: { type: String, default: 'INR' },
    prices: { type: Schema.Types.Mixed, default: {} }, // per BillingInterval -> number (major units)
    originalPrices: { type: Schema.Types.Mixed },
    discountPercent: Number,
    setupFee: Number,
    freeTrialDays: Number,
    customQuote: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    archived: { type: Boolean, default: false },
    publiclyVisible: { type: Boolean, default: true },
    showPricingCard: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
    features: { type: [Schema.Types.Mixed], default: [] }, // PlanFeatureAssignment[]
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SubscriptionPlanSchema.index({ active: 1, archived: 1, displayOrder: 1 });
SubscriptionPlanSchema.index({ publiclyVisible: 1 });
export const SubscriptionPlanModel = model('SubscriptionPlan', SubscriptionPlanSchema, 'subscriptionPlans');

const FeatureDefinitionSchema = new Schema(
  {
    _id: str,
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: str,
    category: { type: String, required: true },
    module: str, // SidebarModuleKey when the feature gates a vendor module
    entitlementKey: { type: String, enum: ['whatsappAlerts', 'emailAlerts'] },
    limitKey: str,
    implemented: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
FeatureDefinitionSchema.index({ category: 1, displayOrder: 1 });
export const FeatureDefinitionModel = model('FeatureDefinition', FeatureDefinitionSchema, 'featureDefinitions');

const SubscriptionSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    planId: str,
    status: {
      type: String,
      enum: ['trial', 'active', 'expired', 'suspended', 'cancelled'],
      default: 'active',
    },
    billingInterval: { type: String, enum: ['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time'] },
    paymentStatus: { type: String, enum: ['unpaid', 'paid', 'trial', 'manual'], default: 'manual' },
    isTrial: { type: Boolean, default: false },
    isDemo: { type: Boolean, default: false },
    demoExpiresAt: isoString,
    trialEndsAt: isoString,
    currentPeriodStart: isoString,
    currentPeriodEnd: isoString,
    limitOverrides: { type: Schema.Types.Mixed },
    featureOverrides: { type: Schema.Types.Mixed },
    // SaaS coupon applied at assignment (Module 9.7)
    couponId: str,
    couponCode: str,
    couponDiscountPaise: { type: Number },
    originalAmountPaise: { type: Number },
    finalAmountPaise: { type: Number },
    /** Recurring per-interval charge in integer paise (post-discount, excl. one-time fees). Module 9.8. */
    recurringAmountPaise: { type: Number },
    adminNotes: str,
    assignedBy: str,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SubscriptionSchema.index({ vendorId: 1, status: 1 });
SubscriptionSchema.index({ vendorId: 1, createdAt: -1 });
SubscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
SubscriptionSchema.index({ createdAt: -1 });
export const SubscriptionModel = model('Subscription', SubscriptionSchema, 'subscriptions');

const DemoEnquirySchema = new Schema(
  {
    _id: str,
    name: { type: String, required: true },
    restaurantName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, required: true },
    restaurantType: str,
    tableCount: Number,
    city: str,
    preferredDemoDate: str,
    preferredContactMethod: { type: String, enum: ['phone', 'email', 'whatsapp'] },
    currentSystem: str,
    selectedPlanId: str,
    message: str,
    status: {
      type: String,
      enum: ['new', 'contacted', 'demo_scheduled', 'demo_completed', 'converted', 'not_interested', 'rejected'],
      default: 'new',
    },
    priority: { type: String, enum: ['low', 'normal', 'high'], default: 'normal' },
    adminNotes: str,
    assignedTo: str,
    statusHistory: { type: [Schema.Types.Mixed], default: [] },
    source: { type: String, default: 'landing_page' },
    // Structured lead acquisition channel (Phase 9.1 lead management).
    leadSource: {
      type: String,
      enum: ['website', 'phone', 'whatsapp', 'referral', 'social_media', 'other'],
    },
    demoVendorId: str,
    convertedSubscriptionId: str,
    convertedAt: isoString,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
DemoEnquirySchema.index({ status: 1, createdAt: -1 });
DemoEnquirySchema.index({ createdAt: -1 });
DemoEnquirySchema.index({ phone: 1, createdAt: -1 });
DemoEnquirySchema.index({ email: 1, createdAt: -1 });
DemoEnquirySchema.index({ leadSource: 1, createdAt: -1 });
DemoEnquirySchema.index({ status: 1, leadSource: 1 });
export const DemoEnquiryModel = model('DemoEnquiry', DemoEnquirySchema, 'demoEnquiries');

const SubscriptionHistorySchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    action: { type: String, required: true },
    fromPlanId: str,
    toPlanId: str,
    actorId: str,
    notes: str,
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SubscriptionHistorySchema.index({ vendorId: 1, createdAt: -1 });
SubscriptionHistorySchema.index({ createdAt: -1 });
export const SubscriptionHistoryModel = model('SubscriptionHistory', SubscriptionHistorySchema, 'subscriptionHistory');

// =========================================================================
// RATE LIMITS (shared across serverless instances; TTL-cleaned)
// =========================================================================
const RateLimitSchema = new Schema(
  {
    _id: str, // `${bucket}:${key}`
    hits: { type: [Date], default: [] },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: false, versionKey: false }
);
RateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RateLimitModel = model('RateLimit', RateLimitSchema, 'rateLimits');

// =========================================================================
// SAAS NOTIFICATIONS (platform-scoped; delivery-status tracked, provider-ready)
// =========================================================================
const SaasNotificationSchema = new Schema(
  {
    _id: str,
    kind: { type: String, required: true }, // e.g. 'demo_expiry_reminder' | 'demo_expired'
    vendorId: str,
    subscriptionId: str,
    enquiryId: str,
    channel: { type: String, enum: ['in_app', 'email', 'whatsapp'], required: true },
    status: { type: String, enum: ['queued', 'sent', 'failed', 'skipped'], required: true },
    // Unique per logical notification+channel — guarantees idempotent scheduling.
    dedupeKey: str,
    scheduledFor: isoString,
    sentAt: isoString,
    error: str,
    reason: str,
    payload: { type: Schema.Types.Mixed },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SaasNotificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
SaasNotificationSchema.index({ vendorId: 1, createdAt: -1 });
SaasNotificationSchema.index({ kind: 1, createdAt: -1 });
SaasNotificationSchema.index({ status: 1, scheduledFor: 1 });
export const SaasNotificationModel = model('SaasNotification', SaasNotificationSchema, 'saasNotifications');

// =========================================================================
// SAAS SCHEDULED JOBS (persistent lock + run tracking for Vercel Cron)
// =========================================================================
const SaasScheduledJobSchema = new Schema(
  {
    _id: str,
    jobKey: { type: String, required: true },
    status: { type: String, enum: ['idle', 'running', 'success', 'failed'], default: 'idle' },
    lockedAt: isoString,
    lockedBy: str,
    attempts: { type: Number, default: 0 },
    lastRunAt: isoString,
    lastFinishedAt: isoString,
    lastError: str,
    lastResult: { type: Schema.Types.Mixed },
    recentRuns: {
      type: [
        {
          _id: false,
          at: isoString,
          status: { type: String },
          error: str,
          stats: { type: Schema.Types.Mixed },
        },
      ],
      default: [],
    },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SaasScheduledJobSchema.index({ jobKey: 1 }, { unique: true });
export const SaasScheduledJobModel = model('SaasScheduledJob', SaasScheduledJobSchema, 'saasScheduledJobs');

// =========================================================================
// FEATURE USAGE DAILY (aggregated SaaS analytics — Module 9.4)
// One doc per vendor+feature+UTC-day; atomic $inc upserts, no raw events.
// =========================================================================
const FeatureUsageDailySchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true },
    featureKey: { type: String, required: true },
    date: { type: String, required: true }, // YYYY-MM-DD (UTC)
    usageCount: { type: Number, default: 0 },
    actions: { type: Schema.Types.Mixed, default: {} }, // {created: n, updated: n, ...}
    lastUsedAt: isoString,
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
FeatureUsageDailySchema.index({ vendorId: 1, featureKey: 1, date: 1 }, { unique: true });
FeatureUsageDailySchema.index({ featureKey: 1, date: 1 });
FeatureUsageDailySchema.index({ vendorId: 1, date: 1 });
FeatureUsageDailySchema.index({ date: 1 });
export const FeatureUsageDailyModel = model('FeatureUsageDaily', FeatureUsageDailySchema, 'featureUsageDaily');

// =========================================================================
// OFFER / COUPON REDEMPTIONS (restaurant offers — per-customer usage limits)
// =========================================================================
// One doc per successful (or reserved) offer redemption. `identityKeys` are
// SHA-256 hashes of normalized identifiers — raw phone/email are never
// persisted here. `reservationKey` (payment intent id or order id) makes
// payment retries and webhook replays idempotent.
const OfferRedemptionSchema = new Schema(
  {
    _id: str,
    offerKey: { type: String, required: true }, // `${scope}:${vendorId|'platform'}:${offerId}`
    scope: { type: String, enum: ['vendor', 'platform', 'popup'], required: true },
    vendorId: str,
    offerId: { type: String, required: true },
    code: { type: String, required: true },
    orderId: str,
    reservationKey: str,
    customerId: str,
    customerName: str,
    maskedPhone: str,
    maskedEmail: str,
    identityKeys: { type: [String], default: [] },
    discountAmount: money,
    status: {
      type: String,
      enum: ['reserved', 'redeemed', 'voided', 'released'],
      default: 'redeemed',
      index: true,
    },
    redeemedAt: isoString,
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
OfferRedemptionSchema.index({ offerKey: 1, status: 1, createdAt: -1 });
OfferRedemptionSchema.index({ vendorId: 1, createdAt: -1 });
OfferRedemptionSchema.index({ orderId: 1 }, { unique: true, sparse: true });
OfferRedemptionSchema.index({ reservationKey: 1 }, { unique: true, sparse: true });
OfferRedemptionSchema.index({ identityKeys: 1 });
OfferRedemptionSchema.index({ customerId: 1 });
export const OfferRedemptionModel = model('OfferRedemption', OfferRedemptionSchema, 'offerRedemptions');

// Atomic per-identity usage counters — the authoritative guard for
// perCustomerLimit under concurrent checkouts (mirrors saasCouponCustomerUsage).
// identityKey '*' is the global total-redemption counter for totalLimit.
const OfferUsageCounterSchema = new Schema(
  {
    _id: str, // `${offerKey}|${identityKey}`
    offerKey: { type: String, required: true },
    identityKey: { type: String, required: true },
    count: { type: Number, default: 0 },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
OfferUsageCounterSchema.index({ offerKey: 1, identityKey: 1 }, { unique: true });
OfferUsageCounterSchema.index({ offerKey: 1 });
export const OfferUsageCounterModel = model('OfferUsageCounter', OfferUsageCounterSchema, 'offerUsageCounters');

// Offer "claims" — a customer saving/copying a coupon in the Offer Center.
// Claims NEVER consume redemption slots; they only feed the optional
// maxClaims cap and the vendor's "claimed by" analytics. `_id` is
// `${offerKey}|${primaryIdentityKey}` so one customer can claim an offer once
// even across identifier presentations (phone vs email vs session).
const OfferClaimSchema = new Schema(
  {
    _id: str,
    offerKey: { type: String, required: true },
    scope: { type: String, enum: ['vendor', 'platform', 'popup'], required: true },
    vendorId: str,
    offerId: { type: String, required: true },
    code: { type: String, required: true },
    customerId: str,
    customerName: str,
    maskedPhone: str,
    maskedEmail: str,
    /** Deterministic strongest identity key — drives the unique _id. */
    primaryIdentityKey: { type: String, required: true },
    /** All hashed identity keys seen for this customer at claim time. */
    identityKeys: { type: [String], default: [] },
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
OfferClaimSchema.index({ offerKey: 1, createdAt: -1 });
OfferClaimSchema.index({ vendorId: 1, createdAt: -1 });
OfferClaimSchema.index({ identityKeys: 1 });
OfferClaimSchema.index({ customerId: 1 });
export const OfferClaimModel = model('OfferClaim', OfferClaimSchema, 'offerClaims');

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

// =========================================================================
// PLAN RECOMMENDATIONS (Module 9.5 — intelligent upgrade suggestions)
// =========================================================================
const PlanRecommendationSchema = new Schema(
  {
    vendorId: { type: String, required: true, index: true },
    currentPlanId: { type: String, default: null },
    suggestedPlanId: { type: String, required: true },
    triggerType: {
      type: String,
      enum: ['limit_threshold', 'limit_consistent', 'feature_locked'],
      required: true,
    },
    featureKey: { type: String, default: null },
    limitKey: { type: String, default: null },
    usage: { type: Number, default: null },
    limit: { type: Schema.Types.Mixed, default: null }, // number | 'unlimited'
    percent: { type: Number, default: null },
    message: { type: String, required: true },
    status: {
      type: String,
      enum: ['active', 'dismissed', 'accepted', 'expired'],
      default: 'active',
      index: true,
    },
    // vendorId:currentPlanId:suggestedPlanId:triggerType:featureKey|limitKey
    dedupeKey: { type: String, required: true, unique: true },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } }
);
PlanRecommendationSchema.index({ vendorId: 1, status: 1 });
PlanRecommendationSchema.index({ status: 1, triggerType: 1 });
export const PlanRecommendationModel = model(
  'PlanRecommendation',
  PlanRecommendationSchema,
  'planRecommendations'
);

// =========================================================================
// QUOTATIONS (Module 9.6 — custom enterprise sales)
// =========================================================================
// All monetary fields (*Paise) are integer paise — never floats.
const QuotationSchema = new Schema(
  {
    _id: str,
    quotationNumber: { type: String, required: true, unique: true },
    enquiryId: str,
    vendorId: str,
    clientName: { type: String, required: true },
    companyName: str,
    email: str,
    phone: str,
    basePlanId: str,
    billingInterval: { type: String, enum: ['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time'] },
    customBaseAmountPaise: { type: Number },
    customFeatures: { type: [Schema.Types.Mixed], default: [] },
    customLimits: { type: [Schema.Types.Mixed], default: [] },
    setupFeePaise: { type: Number, default: 0 },
    discountType: { type: String, enum: ['none', 'fixed', 'percent'], default: 'none' },
    discountValue: { type: Number, default: 0 },
    serviceChargePercent: { type: Number, default: 0 },
    taxRatePercent: { type: Number, default: 0 },
    validUntil: isoString,
    termsAndConditions: str,
    notes: str,
    // Computed snapshot (integer paise)
    baseAmountPaise: { type: Number, required: true, default: 0 },
    discountAmountPaise: { type: Number, default: 0 },
    serviceChargesPaise: { type: Number, default: 0 },
    taxAmountPaise: { type: Number, default: 0 },
    finalAmountPaise: { type: Number, required: true, default: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted'],
      default: 'draft',
      index: true,
    },
    acceptedSnapshot: { type: Schema.Types.Mixed },
    createdBy: str,
    sentAt: isoString,
    acceptedAt: isoString,
    acceptedBy: str,
    rejectedAt: isoString,
    convertedAt: isoString,
    convertedSubscriptionId: str,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
QuotationSchema.index({ status: 1, createdAt: -1 });
QuotationSchema.index({ enquiryId: 1 });
QuotationSchema.index({ vendorId: 1 });
QuotationSchema.index({ clientName: 1 });
export const QuotationModel = model('Quotation', QuotationSchema, 'quotations');

// =========================================================================
// SAAS SUBSCRIPTION COUPONS (Module 9.7)
// Completely separate from restaurant food/order coupons.
// =========================================================================
const SaasCouponSchema = new Schema(
  {
    _id: str,
    code: { type: String, required: true, unique: true }, // normalized UPPERCASE
    name: { type: String, required: true },
    description: str,
    discountType: { type: String, enum: ['percentage', 'fixed'], required: true },
    /** Whole percent (1-100) for percentage, integer paise for fixed. */
    discountValue: { type: Number, required: true },
    maximumDiscountPaise: { type: Number },
    minimumAmountPaise: { type: Number, default: 0 },
    startsAt: isoString,
    expiresAt: isoString,
    totalUsageLimit: { type: Number },
    perCustomerUsageLimit: { type: Number },
    usageCount: { type: Number, default: 0 },
    applicablePlanIds: { type: [String], default: [] }, // empty = all plans
    applicableBillingIntervals: { type: [String], default: [] }, // empty = all
    firstSubscriptionOnly: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: str,
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SaasCouponSchema.index({ isActive: 1, code: 1 });
SaasCouponSchema.index({ expiresAt: 1 });
export const SaasCouponModel = model('SaasCoupon', SaasCouponSchema, 'saasCoupons');

const SaasCouponRedemptionSchema = new Schema(
  {
    _id: str,
    couponId: { type: String, required: true, index: true },
    code: { type: String, required: true },
    vendorId: { type: String, required: true, index: true },
    subscriptionId: { type: String, required: true },
    quotationId: str,
    originalAmountPaise: { type: Number, required: true },
    discountAmountPaise: { type: Number, required: true },
    finalAmountPaise: { type: Number, required: true },
    status: { type: String, enum: ['redeemed', 'voided'], default: 'redeemed' },
    redeemedAt: isoString,
    createdAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
// Per-customer usage counters — atomic guard for perCustomerUsageLimit under
// concurrent redemptions (check-then-insert on redemptions alone is racy).
const SaasCouponCustomerUsageSchema = new Schema(
  {
    _id: str,
    couponId: { type: String, required: true },
    vendorId: { type: String, required: true },
    count: { type: Number, default: 0 },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
SaasCouponCustomerUsageSchema.index({ couponId: 1, vendorId: 1 }, { unique: true });
export const SaasCouponCustomerUsageModel = model(
  'SaasCouponCustomerUsage',
  SaasCouponCustomerUsageSchema,
  'saasCouponCustomerUsage'
);

// One coupon redemption per subscription — duplicate-application guard.
SaasCouponRedemptionSchema.index({ subscriptionId: 1 }, { unique: true });
SaasCouponRedemptionSchema.index({ couponId: 1, vendorId: 1 });
SaasCouponRedemptionSchema.index({ vendorId: 1, createdAt: -1 });
export const SaasCouponRedemptionModel = model(
  'SaasCouponRedemption',
  SaasCouponRedemptionSchema,
  'saasCouponRedemptions'
);

// =========================================================================
// SAAS SUBSCRIPTION PAYMENT LEDGER (Module 9.8)
// Completely separate from restaurant `payments` — only `status:'paid'`
// records count as collected revenue. Integer paise throughout.
// =========================================================================
const SaasSubscriptionPaymentSchema = new Schema(
  {
    _id: str,
    vendorId: { type: String, required: true, index: true },
    subscriptionId: { type: String, required: true, index: true },
    quotationId: str,
    amountPaise: { type: Number, required: true }, // integer paise, > 0
    currency: { type: String, default: 'INR' },
    paymentMethod: { type: String, enum: ['cash', 'upi', 'bank_transfer', 'card', 'other'], default: 'other' },
    paymentReference: str,
    status: { type: String, enum: ['pending', 'paid', 'failed', 'refunded', 'voided'], default: 'pending', index: true },
    paymentDate: isoString, // admin-declared billing date; effective date fallback below
    confirmedAt: isoString,
    confirmedBy: str,
    refundedAt: isoString,
    refundedBy: str,
    notes: str,
    idempotencyKey: { type: String, required: true },
    createdBy: str,
    /** Audit trail: [{action, actorId, at, note?}] — create/confirm/fail/refund/void. */
    events: { type: [Schema.Types.Mixed], default: [] },
    createdAt: isoString,
    updatedAt: isoString,
  },
  { timestamps: false, versionKey: false }
);
// Duplicate-payment guard.
SaasSubscriptionPaymentSchema.index({ idempotencyKey: 1 }, { unique: true });
SaasSubscriptionPaymentSchema.index({ vendorId: 1, createdAt: -1 });
SaasSubscriptionPaymentSchema.index({ status: 1, paymentDate: 1 });
SaasSubscriptionPaymentSchema.index({ subscriptionId: 1, status: 1 });
SaasSubscriptionPaymentSchema.index({ createdAt: -1 });
export const SaasSubscriptionPaymentModel = model(
  'SaasSubscriptionPayment',
  SaasSubscriptionPaymentSchema,
  'saasSubscriptionPayments'
);

export type AnyModel = mongoose.Model<unknown>;
