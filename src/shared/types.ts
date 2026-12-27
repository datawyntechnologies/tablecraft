export type SidebarModuleKey =
  | 'overview'
  | 'live_orders'
  | 'pos_billing'
  | 'menu'
  | 'qr_tables'
  | 'crm'
  | 'campaigns'
  | 'offers'
  | 'reviews'
  | 'analytics'
  | 'users'
  | 'settings';

export interface SidebarModuleMeta {
  key: SidebarModuleKey;
  label: string;
  path: string;
  description: string;
}

export const SIDEBAR_MODULES: SidebarModuleMeta[] = [
  {
    key: 'overview',
    label: 'Dashboard Overview',
    path: '/vendor/dashboard',
    description: 'Daily revenue, live tables, and operational summary',
  },
  {
    key: 'live_orders',
    label: 'Live Orders & KOT',
    path: '/vendor/orders',
    description: 'Real-time kitchen order tickets and status progression',
  },
  {
    key: 'pos_billing',
    label: 'POS Billing & Tables',
    path: '/vendor/pos',
    description: 'Table grid, bill merging, walk-in billing, and GST receipts',
  },
  {
    key: 'menu',
    label: 'Menu Management',
    path: '/vendor/menu',
    description: 'Dishes, categories, modifiers, dietary tags, and availability',
  },
  {
    key: 'qr_tables',
    label: 'QR Codes & Table Setup',
    path: '/vendor/qr-tables',
    description: 'Floor zones, table setup, and downloadable table QR codes',
  },
  {
    key: 'crm',
    label: 'CRM & Customers',
    path: '/vendor/crm',
    description: 'Customer profiles, spend history, VIP tags, and instant outreach',
  },
  {
    key: 'campaigns',
    label: 'Campaigns (WhatsApp & Email)',
    path: '/vendor/campaigns',
    description: 'Automated templates, notification logs, and promo broadcasts',
  },
  {
    key: 'offers',
    label: 'Offers & Popups',
    path: '/vendor/offers',
    description: 'Special offer cards, promo code generator, and promotional popup banner',
  },
  {
    key: 'reviews',
    label: 'Reviews & Feedback',
    path: '/vendor/reviews',
    description: 'Customer reviews, approval workflow, and public testimonials',
  },
  {
    key: 'analytics',
    label: 'Analytics & Reports',
    path: '/vendor/analytics',
    description: 'Category mix, peak hours, and payment mode breakdown',
  },
  {
    key: 'users',
    label: 'Users & Roles',
    path: '/vendor/users',
    description: 'Dashboard staff accounts, custom roles, and permissions',
  },
  {
    key: 'settings',
    label: 'Vendor Settings & Website Branding',
    path: '/vendor/settings',
    description: 'Restaurant profile, theme colors, hero banner, and alert toggles',
  },
];

export interface SeoConfig {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
  canonicalUrl?: string;
  robotsIndex: boolean;
  structuredDataEnabled: boolean;
}

export interface OrderTypeConfig {
  dineIn: boolean;
  takeaway: boolean;
  delivery: boolean;
  deliveryFee: number;
  freeDeliveryAbove: number;
  estimatedPickupMins: number;
  estimatedDeliveryMins: number;
}

export type PaymentGatewayProvider = 'auto' | 'razorpay' | 'stripe' | 'built_in';

export interface PaymentMethodsConfig {
  cash: boolean;
  card: boolean;
  upi: boolean;
  upiId?: string;
  gatewayProvider?: PaymentGatewayProvider;
}

export interface PublicPaymentCapabilities {
  razorpayEnabled: boolean;
  razorpayKeyId?: string;
  stripeEnabled: boolean;
  stripePublishableKey?: string;
}

export interface PaymentIntentResponse {
  intentId: string;
  clientToken: string;
  provider: 'razorpay' | 'stripe' | 'built_in';
  paymentMethod: 'upi' | 'card';
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  expiresAt: string;
  restaurantName: string;
  upiUri?: string;
  upiQrDataUrl?: string;
  upiId?: string;
  razorpayOrderId?: string;
  razorpayKeyId?: string;
  stripeClientSecret?: string;
  stripePublishableKey?: string;
  breakdown: {
    subtotal: number;
    discountAmount: number;
    taxPercentage: number;
    taxAmount: number;
    deliveryFee: number;
    total: number;
  };
}

export interface SpecialOffer {
  id: string;
  title: string;
  subtitle: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrder: number;
  accentColor?: string;
  imageUrl?: string;
  active: boolean;
  /** Max successful redemptions per customer identity. Undefined = unlimited. */
  perCustomerLimit?: number;
  /** Max total successful redemptions across all customers. Undefined = unlimited. */
  totalLimit?: number;
  /** Max discount amount cap (mainly for percent offers). Undefined = no cap. */
  maxDiscount?: number;
  /** Max distinct customers allowed to claim/save this offer. Undefined = unlimited. */
  maxClaims?: number;
  /** ISO-8601 validity window (optional). */
  startsAt?: string;
  expiresAt?: string;
}

export interface OfferPopupConfig {
  enabled: boolean;
  kicker: string;
  title: string;
  description: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrder: number;
  ctaLabel: string;
  imageUrl: string;
  delaySeconds: number;
  /** Max successful redemptions per customer identity. Undefined = unlimited. */
  perCustomerLimit?: number;
  /** Max total successful redemptions across all customers. Undefined = unlimited. */
  totalLimit?: number;
  /** Max discount amount cap (mainly for percent offers). Undefined = no cap. */
  maxDiscount?: number;
  /** Max distinct customers allowed to claim/save this offer. Undefined = unlimited. */
  maxClaims?: number;
  /** ISO-8601 validity window (optional). */
  startsAt?: string;
  expiresAt?: string;
}

export interface VendorEntitlements {
  whatsappAlerts: boolean;
  emailAlerts: boolean;
  collectPhone?: boolean;
  collectEmail?: boolean;
  sidebarModules: Record<SidebarModuleKey, boolean>;
}

// =========================================================================
// LOGIN PAGE BRANDING
// =========================================================================
// Display-only configuration for the unified login page. Stored per-scope:
// platform-wide on PlatformSettings.loginBranding and per-tenant on
// VendorSettings.loginBranding. Never contains credentials or internal data.
export interface LoginBrandingLeftSection {
  heading?: string;
  highlightedText?: string;
  tagline?: string;
  description?: string;
  backgroundImageUrl?: string;
  overlayOpacity?: number;
  decorativeImageUrl?: string;
}

export interface LoginBrandingLoginCard {
  logoUrl?: string;
  heading?: string;
  description?: string;
  buttonLabel?: string;
  securityMessage?: string;
}

export interface LoginBrandingContent {
  logoUrl?: string;
  brandName?: string;
  primaryColor?: string;
  secondaryColor?: string;
  buttonColor?: string;
  backgroundColor?: string;
  leftSection?: LoginBrandingLeftSection;
  loginCard?: LoginBrandingLoginCard;
}

export interface LoginBranding extends LoginBrandingContent {
  publishedAt?: string;
}

export type LoginBrandingSource = 'vendor' | 'platform' | 'default';

export interface PublicLoginBrandingResponse {
  branding: LoginBranding;
  source: LoginBrandingSource;
  vendorSlug?: string;
}

export interface LoginBrandingSettingsResponse {
  published: LoginBranding | null;
  draft: LoginBrandingContent | null;
  effective: LoginBranding;
  updatedAt?: string;
}

export interface VendorSettings {
  restaurantName: string;
  logoUrl: string;
  tagline: string;
  cuisineType: string;
  phone: string;
  supportEmail: string;
  address: string;
  gstin: string;
  currencySymbol: string;
  taxPercentage: number;
  primaryColor: string;
  secondaryColor: string;
  themeMode: 'light' | 'dark';
  heroBannerUrl: string;
  openingHours: string;
  vendorWhatsappEnabled: boolean;
  vendorEmailEnabled: boolean;
  orderTypes?: OrderTypeConfig;
  paymentMethods?: PaymentMethodsConfig;
  seo?: SeoConfig;
  menuCategories?: string[];
  specialOffers?: SpecialOffer[];
  offerPopup?: OfferPopupConfig;
  loginBranding?: LoginBranding;
}

export interface Vendor {
  id: string;
  slug: string;
  status: 'active' | 'suspended';
  loginEmail: string;
  loginUsername: string;
  passwordHash?: string;
  /**
   * SaaS lifecycle marker. When true the vendor MUST hold a subscription —
   * a missing subscription resolves to restricted access, never grandfathered.
   * Legacy vendors (created before SaaS billing) leave this unset/false and
   * keep grandfathered full access until an admin assigns a plan.
   */
  requiresSubscription?: boolean;
  entitlements: VendorEntitlements;
  settings: VendorSettings;
  createdAt: string;
  updatedAt: string;
}

export interface PublicVendorProfile {
  id: string;
  slug: string;
  status: 'active' | 'suspended';
  settings: VendorSettings;
  activeChannels: {
    whatsapp: boolean;
    email: boolean;
    adminWhatsappEnabled: boolean;
    adminEmailEnabled: boolean;
    collectPhone: boolean;
    collectEmail: boolean;
  };
}

export interface SuperAdminAccount {
  id: string;
  email: string;
  username: string;
  name: string;
  passwordHash: string;
}

export interface DiningTable {
  id: string;
  vendorId: string;
  number: string;
  label: string;
  capacity: number;
  zone: string;
  status: 'vacant' | 'occupied';
  activeOrderIds: string[];
  /** Dining-session id for the current occupancy epoch (QR dine-in orders). */
  activeSessionId?: string;
}

export interface MenuModifier {
  id: string;
  name: string;
  price: number;
}

/** A fixed component inside a combo product. */
export interface ComboComponent {
  menuItemId: string;
  qty: number;
}

export type DietaryType = 'veg' | 'non_veg' | 'vegan' | 'gluten_free';

export interface MenuItem {
  id: string;
  vendorId: string;
  name: string;
  description: string;
  category: string;
  /**
   * Individual selling price. `null` means "no individual price" — only
   * allowed for `availabilityType: 'combo_only'` components, which are never
   * sold standalone. Combos and common products always have a numeric price.
   */
  price: number | null;
  dietary: DietaryType;
  dietaryTags?: string[];
  imageUrl: string;
  available: boolean;
  prepTimeMins: number;
  modifiers: MenuModifier[];
  rating?: number;
  review?: string;
  badge?: string;
  /** 'single' (default) or 'combo'. Combos sell as one item containing fixed components. */
  productType?: 'single' | 'combo';
  /**
   * 'common' (default) products are visible and purchasable on the public menu.
   * 'combo_only' products are hidden from the public menu and can only be sold
   * as components inside combo products.
   */
  availabilityType?: 'common' | 'combo_only';
  /** Component products for combo items (references other menu item ids). */
  comboItems?: ComboComponent[];
}

export type OrderStatus = 'placed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
export type OrderSource = 'qr' | 'pos_walkin' | 'pos_table';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type PaymentMode = 'cash' | 'upi' | 'card' | 'split';

/** Snapshot of one combo component stored on an order/bill line. */
export interface OrderComboComponent {
  menuItemId: string;
  name: string;
  qty: number;
  /** Component's individual price at order time — `null` when unpriced. */
  unitPrice: number | null;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  modifiers: { name: string; price: number }[];
  lineTotal: number;
  notes?: string;
  isCombo?: boolean;
  /** Immutable snapshot of combo contents at order time. */
  comboItems?: OrderComboComponent[];
  /** Sum of component prices at order time (line total across qty), for "you saved" display. */
  comboOriginalTotal?: number;
}

export interface SplitPaymentDetails {
  cash: number;
  upi: number;
  card: number;
}

export interface Order {
  id: string;
  vendorId: string;
  orderNumber: string;
  source: OrderSource;
  orderType?: OrderType;
  tableId?: string;
  tableNumber?: string;
  deliveryAddress?: string;
  deliveryFee?: number;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  items: OrderItem[];
  subtotal: number;
  taxPercentage: number;
  taxAmount: number;
  discountAmount: number;
  promoCode?: string;
  total: number;
  status: OrderStatus;
  cancelledBy?: 'customer' | 'vendor';
  cancelReason?: string;
  paymentStatus: 'unpaid' | 'paid';
  paymentMode?: PaymentMode;
  paymentGateway?: string;
  paymentTransactionId?: string;
  paymentLast4?: string;
  paymentVerifiedAt?: string;
  splitDetails?: SplitPaymentDetails;
  billId?: string;
  /** QR-menu customer session that placed this order (browser continuity). */
  customerSessionId?: string;
  /** Table dining-session epoch this order belongs to. */
  diningSessionId?: string;
  /** SHA-256 hash of the per-order tracking token (never the raw token). */
  trackTokenHash?: string;
  rating?: number;
  review?: string;
  ratedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  vendorId: string;
  billNumber: string;
  orderType?: OrderType;
  tableId?: string;
  tableNumber?: string;
  deliveryAddress?: string;
  deliveryFee?: number;
  orderIds: string[];
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  taxPercentage: number;
  taxAmount: number;
  total: number;
  paymentMode: PaymentMode;
  paymentGateway?: string;
  paymentTransactionId?: string;
  paymentLast4?: string;
  splitDetails?: SplitPaymentDetails;
  vendorSnapshot: {
    restaurantName: string;
    address: string;
    gstin: string;
    phone: string;
    currencySymbol: string;
  };
  createdAt: string;
}

export interface Customer {
  id: string;
  vendorId: string;
  name: string;
  phone?: string;
  email?: string;
  visitCount: number;
  totalSpend: number;
  lastVisitAt: string;
  favoriteDishes: Record<string, number>;
  tags: string[];
  createdAt: string;
}

export interface NotificationTemplate {
  id: string;
  vendorId: string;
  key: 'order_confirmation' | 'status_update' | 'digital_invoice' | 'promo_campaign';
  name: string;
  channel: 'whatsapp' | 'email';
  subject?: string;
  body: string;
}

export interface NotificationLog {
  id: string;
  vendorId: string;
  orderId?: string;
  campaignId?: string;
  channel: 'whatsapp' | 'email';
  recipient: string;
  subject?: string;
  templateName: string;
  messagePreview: string;
  status: 'sent' | 'skipped_admin_disabled' | 'skipped_vendor_disabled' | 'failed';
  reason?: string;
  createdAt: string;
}

export interface Campaign {
  id: string;
  vendorId: string;
  title: string;
  channel: 'whatsapp' | 'email';
  targetTag: 'all' | 'VIP' | 'Repeat' | 'New';
  subject?: string;
  message: string;
  sentCount: number;
  skippedCount: number;
  createdAt: string;
}

export interface PlatformSocialLinks {
  website: string;
  instagram: string;
  twitter: string;
  linkedin: string;
  facebook: string;
}

export interface PlatformSettings {
  companyName: string;
  logoUrl: string;
  tagline: string;
  location: string;
  address?: string;
  primaryColor?: string;
  secondaryColor?: string;
  contactEmail: string;
  contactPhone: string;
  socialLinks: PlatformSocialLinks;
  seo?: SeoConfig;
  specialOffers?: SpecialOffer[];
  offerPopup?: OfferPopupConfig;
  loginBranding?: LoginBranding;
  saas?: SaasSettings;
  updatedAt: string;
}

// =========================================================================
// VENDOR RBAC — PERMISSION CATALOG
// =========================================================================
export type PermissionModuleKey =
  | 'dashboard'
  | 'orders'
  | 'menu'
  | 'categories'
  | 'tables_qr'
  | 'pos'
  | 'crm'
  | 'reviews'
  | 'offers'
  | 'analytics'
  | 'settings'
  | 'users';

export interface PermissionActionMeta {
  key: string;
  label: string;
}

export interface PermissionModuleMeta {
  key: PermissionModuleKey;
  label: string;
  actions: PermissionActionMeta[];
}

export const PERMISSION_CATALOG: PermissionModuleMeta[] = [
  { key: 'dashboard', label: 'Dashboard', actions: [{ key: 'view', label: 'View' }] },
  {
    key: 'orders',
    label: 'Orders',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'update_status', label: 'Update Status' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'menu',
    label: 'Menu Management',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'categories',
    label: 'Categories',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'tables_qr',
    label: 'Tables & QR',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'pos',
    label: 'POS & Billing',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'crm',
    label: 'Customers / CRM',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'reviews',
    label: 'Reviews & Feedback',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'approve', label: 'Approve' },
      { key: 'hide', label: 'Hide' },
      { key: 'reply', label: 'Reply' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'offers',
    label: 'Offers & Campaigns',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
  {
    key: 'analytics',
    label: 'Analytics',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'edit', label: 'Edit' },
    ],
  },
  {
    key: 'users',
    label: 'User Management',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
    ],
  },
];

export type VendorPermissions = Partial<Record<PermissionModuleKey, string[]>>;

// Maps each sidebar module to the RBAC permission module + sidebar gate that controls it.
export const SIDEBAR_PERMISSION_MAP: Record<SidebarModuleKey, { perm: PermissionModuleKey; sidebar: SidebarModuleKey }> = {
  overview: { perm: 'dashboard', sidebar: 'overview' },
  live_orders: { perm: 'orders', sidebar: 'live_orders' },
  pos_billing: { perm: 'pos', sidebar: 'pos_billing' },
  menu: { perm: 'menu', sidebar: 'menu' },
  qr_tables: { perm: 'tables_qr', sidebar: 'qr_tables' },
  crm: { perm: 'crm', sidebar: 'crm' },
  campaigns: { perm: 'offers', sidebar: 'campaigns' },
  offers: { perm: 'offers', sidebar: 'offers' },
  reviews: { perm: 'reviews', sidebar: 'reviews' },
  analytics: { perm: 'analytics', sidebar: 'analytics' },
  users: { perm: 'users', sidebar: 'users' },
  settings: { perm: 'settings', sidebar: 'settings' },
};

// =========================================================================
// CUSTOMER REVIEWS & FEEDBACK
// =========================================================================
export type ReviewStatus = 'pending' | 'published' | 'hidden';

export interface Review {
  id: string;
  vendorId: string;
  orderId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  rating: number;
  message: string;
  status: ReviewStatus;
  vendorReply?: string;
  repliedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewSummary {
  average: number;
  count: number;
}

// =========================================================================
// VENDOR USERS & CUSTOM ROLES (RBAC)
// =========================================================================
export interface VendorRole {
  id: string;
  vendorId: string;
  name: string;
  permissions: VendorPermissions;
  isSystem?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VendorUser {
  id: string;
  vendorId: string;
  name: string;
  username: string;
  email?: string;
  passwordHash: string;
  roleId: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionUser {
  role: 'super_admin' | 'vendor';
  userId: string;
  email: string;
  username: string;
  name: string;
  vendorId?: string;
  vendorSlug?: string;
  vendorUserId?: string;
}

export interface WsEvent {
  type:
    | 'order:created'
    | 'order:updated'
    | 'order:deleted'
    | 'table:updated'
    | 'vendor:updated'
    | 'vendor:created'
    | 'vendor:deleted'
    | 'menu:updated'
    | 'bill:created'
    | 'bill:deleted'
    | 'crm:updated'
    | 'crm:deleted'
    | 'notification:logged'
    | 'campaign:created'
    | 'review:updated'
    | 'platform:updated';
  vendorId?: string;
  vendorSlug?: string;
  orderId?: string;
  payload: unknown;
}


// =========================================================================
// SAAS: SUBSCRIPTION PLANS, FEATURES, PRICING & DEMO ENQUIRIES
// =========================================================================
export type BillingInterval = 'monthly' | 'quarterly' | 'half_yearly' | 'annual' | 'one_time';

export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'suspended' | 'cancelled';
export type SubscriptionPaymentStatus = 'unpaid' | 'paid' | 'trial' | 'manual';

export type FeatureCategoryKey =
  | 'customer_experience'
  | 'restaurant_management'
  | 'business_management'
  | 'marketing';

export const FEATURE_CATEGORIES: { key: FeatureCategoryKey; label: string }[] = [
  { key: 'customer_experience', label: 'Customer Experience' },
  { key: 'restaurant_management', label: 'Restaurant Management' },
  { key: 'business_management', label: 'Business Management' },
  { key: 'marketing', label: 'Marketing' },
];

/** A reusable, admin-managed feature that can be assigned to plans. */
export interface FeatureDefinition {
  id: string;
  key: string; // stable machine key e.g. 'qr_menu', 'pos_billing'
  name: string;
  description: string;
  category: FeatureCategoryKey;
  /** Sidebar module this feature gates, if any. */
  module?: SidebarModuleKey;
  /** Entitlement flag this feature maps to (whatsappAlerts/emailAlerts). */
  entitlementKey?: 'whatsappAlerts' | 'emailAlerts';
  /** Numeric usage limit this feature controls, if any. */
  limitKey?: string; // e.g. 'tables', 'staff_users', 'menu_items', 'branches', 'restaurants'
  implemented: boolean; // true = exists in app today; false = planned
  active: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Per-plan assignment of a feature: enabled flag + optional numeric limit. */
export interface PlanFeatureAssignment {
  featureId: string;
  enabled: boolean;
  /** number = max allowed, 'unlimited' = no cap, undefined = inherit/default off. */
  limit?: number | 'unlimited';
  description?: string; // optional custom wording shown on pricing card
}

export interface SubscriptionPlanPricing {
  monthly?: number;
  quarterly?: number;
  half_yearly?: number;
  annual?: number;
  one_time?: number;
}

export interface SubscriptionPlan {
  id: string;
  code: string; // stable slug e.g. 'starter'
  name: string;
  description: string;
  badge?: string;
  ctaText?: string;
  recommended?: boolean;
  currency: string; // ISO-ish code, INR default
  prices: SubscriptionPlanPricing; // discounted prices in major units (rupees)
  originalPrices?: SubscriptionPlanPricing; // pre-discount prices
  discountPercent?: number;
  setupFee?: number;
  freeTrialDays?: number;
  customQuote?: boolean; // "Contact sales" style plan
  active: boolean; // can be assigned to vendors
  archived?: boolean;
  publiclyVisible: boolean; // shown on landing page
  showPricingCard?: boolean; // per-card visibility toggle on landing page
  displayOrder: number;
  features: PlanFeatureAssignment[];
  createdAt: string;
  updatedAt: string;
}

// ---- Pricing & landing-page display settings (stored in platformSettings.saas) ----
export interface PricingVisibilitySettings {
  showPricingSection: boolean;
  showPackagePrices: boolean;
  showBillingIntervalSelector: boolean;
  showFeatureComparisonTable: boolean;
  showSetupFees: boolean;
  showDiscounts: boolean;
  showFreeDemoCta: boolean;
  /** Per-plan public card visibility override: planId -> boolean */
  hiddenPlanIds: string[];
}

export interface DemoCtaPlacements {
  hero: boolean;
  navbar: boolean;
  pricing: boolean;
  packageCards: boolean;
  footer: boolean;
  contact: boolean;
}

export interface LandingPageContentSettings {
  pricingTitle: string;
  pricingSubtitle: string;
  pricingDescription: string;
  pricingCtaText: string;
  demoCtaText: string;
  recommendedLabel: string;
  contactSalesText: string;
  trialAnnouncement: string;
  demoCtaPlacements: DemoCtaPlacements;
}

/** Per-reminder toggles for automated demo expiry notifications (Module 9.2). */
export interface DemoReminderSettings {
  /** Notify 3 days before demo expiry. */
  enabled3d: boolean;
  /** Notify 1 day before demo expiry. */
  enabled1d: boolean;
  /** Notify when the demo expires. */
  enabledExpiry: boolean;
}

/** Renewal reminder configuration (Module 9.3). */
export interface RenewalReminderSettings {
  /** Master switch for all subscription renewal reminders. */
  enabled: boolean;
  remind7d: boolean;
  remind3d: boolean;
  remind1d: boolean;
  /** Notify on the renewal/expiry date itself. */
  onExpiry: boolean;
  channels: {
    inApp: boolean;
    email: boolean;
    whatsapp: boolean;
  };
}

/** Intelligent upgrade-suggestion configuration (Module 9.5). */
export interface UpgradeSuggestionSettings {
  enabled: boolean;
  /** Usage percentage of a plan limit that triggers a suggestion (default 80). */
  thresholdPercent: number;
  ruleLimitThreshold: boolean;
  ruleFeatureLocked: boolean;
  /** Sustained-usage variant of the limit rule. */
  ruleConsistentUsage: boolean;
  /** Days of sustained usage required for the consistent-usage rule. */
  consistentDays: number;
  /** Optional admin-wide suffix/message appended to suggestions. */
  customMessage: string;
}

export interface SaasSettings {
  pricing: PricingVisibilitySettings;
  landing: LandingPageContentSettings;
  /** Default demo account access duration in days. */
  demoAccessDays: number;
  /** Reminder toggles for automated demo expiry management. */
  demoReminders: DemoReminderSettings;
  /** Reminder toggles for subscription renewal management. */
  renewalReminders: RenewalReminderSettings;
  /** Intelligent plan upgrade suggestion rules. */
  upgradeSuggestions: UpgradeSuggestionSettings;
  /** Plan automatically assigned as a trial to newly created vendors. */
  defaultPlanId?: string;
}

/** Persistent upgrade recommendation record (Module 9.5). */
export interface PlanRecommendation {
  id: string;
  vendorId: string;
  currentPlanId?: string;
  suggestedPlanId: string;
  triggerType: 'limit_threshold' | 'limit_consistent' | 'feature_locked';
  featureKey?: string;
  limitKey?: string;
  usage?: number;
  limit?: number | 'unlimited';
  percent?: number;
  message: string;
  status: 'active' | 'dismissed' | 'accepted' | 'expired';
  /** Enriched by list endpoints (not stored). */
  vendorName?: string;
  currentPlanName?: string;
  suggestedPlanName?: string;
  createdAt: string;
  updatedAt: string;
}

/** SaaS notification record (platform-scoped, delivery-status tracked). */
export interface SaasNotification {
  id: string;
  kind: string;
  vendorId?: string;
  subscriptionId?: string;
  enquiryId?: string;
  channel: 'in_app' | 'email' | 'whatsapp';
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  scheduledFor?: string;
  sentAt?: string;
  error?: string;
  reason?: string;
  payload?: Record<string, unknown>;
  createdAt: string;
}

/** Admin view of a demo subscription (Module 9.2 demo management). */
export interface DemoSubscriptionInfo {
  subscription: VendorSubscription;
  vendorName?: string;
  vendorSlug?: string;
  enquiryId?: string;
  effectiveStatus: SubscriptionStatus;
  daysRemaining?: number;
  expired: boolean;
}

// ---- Public pricing payload (GET /api/public/pricing) ----
export interface PublicPlanFeature {
  key: string;
  name: string;
  description?: string;
  category: string;
  enabled: boolean;
  limit?: number | 'unlimited';
  implemented: boolean;
}

export interface PublicPricingPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  badge?: string;
  ctaText?: string;
  recommended?: boolean;
  currency: string;
  prices: SubscriptionPlanPricing;
  originalPrices?: SubscriptionPlanPricing;
  discountPercent?: number;
  setupFee?: number;
  freeTrialDays?: number;
  customQuote?: boolean;
  features: PublicPlanFeature[];
}

export interface PublicPricingPayload {
  pricing: PricingVisibilitySettings;
  landing: LandingPageContentSettings;
  demoAccessDays: number;
  plans: PublicPricingPlan[];
}

/** Subscription summary embedded in /api/vendor/bootstrap. */
export interface VendorSubscriptionSummary {
  mode: 'grandfathered' | 'plan' | 'restricted';
  status: SubscriptionStatus | 'none';
  planId?: string;
  planName?: string;
  isTrial: boolean;
  isDemo: boolean;
  daysRemaining?: number;
  currentPeriodEnd?: string;
  trialEndsAt?: string;
  demoExpiresAt?: string;
  billingInterval?: BillingInterval;
  limits: Record<string, number | 'unlimited'>;
  usage: {
    tables: number;
    staff_users: number;
    menu_items: number;
    branches: number;
    restaurants: number;
  };
}

// ---- Demo enquiries ----
export type DemoEnquiryStatus =
  | 'new'
  | 'contacted'
  | 'demo_scheduled'
  | 'demo_completed'
  | 'converted'
  | 'not_interested'
  | 'rejected';

/** Structured lead acquisition channel (Phase 9.1). */
export type LeadSource = 'website' | 'phone' | 'whatsapp' | 'referral' | 'social_media' | 'other';

export const LEAD_SOURCES: { key: LeadSource; label: string }[] = [
  { key: 'website', label: 'Website' },
  { key: 'phone', label: 'Phone' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'referral', label: 'Referral' },
  { key: 'social_media', label: 'Social Media' },
  { key: 'other', label: 'Other' },
];

export interface DemoEnquiry {
  id: string;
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
  status: DemoEnquiryStatus;
  priority: 'low' | 'normal' | 'high';
  adminNotes?: string;
  assignedTo?: string; // super admin user id
  statusHistory: { status: DemoEnquiryStatus; at: string; by?: string; note?: string }[];
  source: string; // e.g. 'landing_page', 'pricing_card', 'manual_entry'
  leadSource?: LeadSource;
  demoVendorId?: string; // set when provisioned
  convertedSubscriptionId?: string;
  convertedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Vendor subscriptions ----
export interface VendorSubscription {
  id: string;
  vendorId: string;
  planId?: string; // undefined = custom/manual (grandfathered or bespoke)
  planCode?: string;
  status: SubscriptionStatus;
  billingInterval?: BillingInterval;
  paymentStatus: SubscriptionPaymentStatus;
  isTrial: boolean;
  isDemo?: boolean;
  demoExpiresAt?: string;
  trialEndsAt?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  /** Per-vendor limit overrides: limitKey -> number | 'unlimited' */
  limitOverrides?: Record<string, number | 'unlimited'>;
  /** Per-vendor feature overrides from accepted quotations (Module 9.6). */
  featureOverrides?: Record<string, { enabled?: boolean; limit?: number | 'unlimited' }>;
  /** SaaS coupon applied at assignment (Module 9.7). */
  couponId?: string;
  couponCode?: string;
  couponDiscountPaise?: number;
  originalAmountPaise?: number;
  finalAmountPaise?: number;
  /** Recurring per-interval charge in integer paise (post-discount, excl. one-time fees). Module 9.8. */
  recurringAmountPaise?: number;
  adminNotes?: string;
  assignedBy?: string;
  createdAt: string;
  updatedAt: string;
}

// ---- SaaS subscription payment ledger (Module 9.8) ----
/** Only status 'paid' counts as collected revenue. Integer paise throughout. */
export type SaasPaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'voided';
export type SaasPaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'card' | 'other';

export interface SaasSubscriptionPayment {
  id: string;
  vendorId: string;
  subscriptionId: string;
  quotationId?: string;
  amountPaise: number;
  currency: string;
  paymentMethod: SaasPaymentMethod;
  paymentReference?: string;
  status: SaasPaymentStatus;
  paymentDate?: string;
  confirmedAt?: string;
  confirmedBy?: string;
  refundedAt?: string;
  refundedBy?: string;
  notes?: string;
  idempotencyKey: string;
  createdBy?: string;
  events: { action: string; actorId?: string; at: string; note?: string }[];
  createdAt: string;
  updatedAt: string;
}

// ---- Quotations (Module 9.6 — custom enterprise sales) ----
/** All monetary fields are integer paise. Never floats. */
export interface QuotationCustomFeature {
  featureKey: string;
  enabled: boolean;
  limit?: number | 'unlimited';
}

export interface QuotationCustomLimit {
  limitKey: string;
  limit: number | 'unlimited';
}

export interface QuotationTotals {
  baseAmountPaise: number;
  discountAmountPaise: number;
  setupFeePaise: number;
  serviceChargesPaise: number;
  taxAmountPaise: number;
  finalAmountPaise: number;
}

export interface QuotationInput {
  enquiryId?: string;
  vendorId?: string;
  clientName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  basePlanId?: string;
  billingInterval?: BillingInterval;
  /** Optional override of the plan's interval price, in paise. */
  customBaseAmountPaise?: number;
  customFeatures?: QuotationCustomFeature[];
  customLimits?: QuotationCustomLimit[];
  setupFeePaise?: number;
  discountType?: 'none' | 'fixed' | 'percent';
  /** Paise when fixed, whole percent (0-100) when percent. */
  discountValue?: number;
  serviceChargePercent?: number;
  taxRatePercent?: number;
  validDays?: number;
  validUntil?: string;
  termsAndConditions?: string;
  notes?: string;
}

export interface Quotation extends QuotationInput {
  id: string;
  quotationNumber: string;
  status: 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'converted';
  currency: string;
  totals: QuotationTotals;
  /** Frozen copy of inputs+totals captured on acceptance. */
  acceptedSnapshot?: Record<string, unknown>;
  createdBy?: string;
  sentAt?: string;
  acceptedAt?: string;
  acceptedBy?: string;
  rejectedAt?: string;
  convertedAt?: string;
  convertedSubscriptionId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Enriched quotation row for admin lists. */
export interface QuotationRow extends Quotation {
  vendorName?: string;
  planName?: string;
  enquiryName?: string;
}

export interface SubscriptionHistoryEntry {
  id: string;
  vendorId: string;
  action: string; // 'created' | 'plan_changed' | 'extended' | 'activated' | 'suspended' | 'cancelled' | 'expired' | 'demo_provisioned' | 'converted'
  fromPlanId?: string;
  toPlanId?: string;
  actorId?: string;
  notes?: string;
  createdAt: string;
}

/** Resolved entitlement view used by admin + vendor bootstrap. */
export interface EffectiveEntitlements {
  /** 'grandfathered' = no subscription record (legacy full access) */
  mode: 'grandfathered' | 'plan' | 'restricted';
  planId?: string;
  planName?: string;
  status: SubscriptionStatus | 'none';
  daysRemaining?: number;
  isTrial: boolean;
  isDemo: boolean;
  sidebarModules: Record<SidebarModuleKey, boolean>;
  /** Plan-gated alert channels (ANDed with vendor-level toggles). */
  alertChannels: { whatsapp: boolean; email: boolean };
  limits: Record<string, number | 'unlimited'>; // 'unlimited' or absent = uncapped
  features: Record<string, { enabled: boolean; limit?: number | 'unlimited'; description?: string }>;
}

// =========================================================================
// OFFER / COUPON REDEMPTIONS (restaurant offers — per-customer limits)
// =========================================================================
export type OfferScope = 'vendor' | 'platform' | 'popup';
export type OfferRedemptionStatus = 'reserved' | 'redeemed' | 'voided' | 'released';

export interface OfferRedemption {
  id: string;
  /** Stable offer key: `${scope}:${vendorId|'platform'}:${offerId}` */
  offerKey: string;
  scope: OfferScope;
  vendorId?: string;
  offerId: string;
  code: string;
  orderId?: string;
  /** Reservation key (payment intent id or order id) for idempotent retries. */
  reservationKey?: string;
  customerId?: string;
  customerName?: string;
  /** Masked phone/email captured at redemption time (e.g. ******3210). */
  maskedPhone?: string;
  maskedEmail?: string;
  /** Hashed identity keys (sha256) — raw phone/email are never stored here. */
  identityKeys: string[];
  discountAmount: number;
  status: OfferRedemptionStatus;
  redeemedAt?: string;
  createdAt: string;
}

export interface OfferRedemptionStats {
  offerKey: string;
  offerId: string;
  scope: OfferScope;
  vendorId?: string;
  code: string;
  title?: string;
  redeemed: number;
  reserved: number;
  /** Number of customers who claimed/saved this offer (0 when untracked). */
  claims?: number;
  totalLimit?: number;
  remainingTotal?: number;
  perCustomerLimit?: number;
  maxClaims?: number;
  remainingClaims?: number;
  startsAt?: string;
  expiresAt?: string;
  active: boolean;
  /** True when expiresAt is in the past. */
  expired?: boolean;
}

export interface PublicOfferStatus {
  code: string;
  title?: string;
  active: boolean;
  expired: boolean;
  notStarted: boolean;
  perCustomerLimit?: number;
  /** Redemptions counted for this visitor's identity (0 when anonymous/unknown). */
  customerUsed: number;
  customerRemaining?: number;
  totalLimit?: number;
  totalRemaining?: number;
  /** True when the current guest has claimed/saved this offer. */
  claimed?: boolean;
}

/** Full offer card payload for the customer-facing Offer Center. */
export type PublicOfferState =
  | 'available'
  | 'claimed'
  | 'used'
  | 'expired'
  | 'fully_redeemed'
  | 'scheduled';

export interface PublicOffer {
  code: string;
  title: string;
  description?: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrder: number;
  maxDiscount?: number;
  perCustomerLimit?: number;
  totalLimit?: number;
  maxClaims?: number;
  startsAt?: string;
  expiresAt?: string;
  /** Successful redemptions so far (reserved + redeemed). */
  totalUsed: number;
  totalRemaining?: number;
  /** Redemptions by the current guest identity. */
  customerUsed: number;
  customerRemaining?: number;
  claims?: number;
  remainingClaims?: number;
  claimed: boolean;
  state: PublicOfferState;
  /** Human-readable reason when the offer cannot be used right now. */
  reason?: string;
}

/** A previously redeemed offer for the "Used Offers" section. */
export interface CustomerOfferHistoryItem {
  code: string;
  title?: string;
  offerKey: string;
  orderId?: string;
  discountAmount: number;
  status: OfferRedemptionStatus;
  redeemedAt?: string;
  createdAt: string;
}

export interface PublicOfferValidation {
  valid: boolean;
  reason?: string;
  code?: string;
  title?: string;
  discountType?: 'percent' | 'flat';
  discountValue?: number;
  discountAmount?: number;
  minOrder?: number;
  maxDiscount?: number;
  perCustomerLimit?: number;
  customerUsed?: number;
  customerRemaining?: number;
  totalLimit?: number;
  totalRemaining?: number;
}
