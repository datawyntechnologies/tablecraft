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
}

export interface VendorEntitlements {
  whatsappAlerts: boolean;
  emailAlerts: boolean;
  collectPhone?: boolean;
  collectEmail?: boolean;
  sidebarModules: Record<SidebarModuleKey, boolean>;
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
}

export interface Vendor {
  id: string;
  slug: string;
  status: 'active' | 'suspended';
  loginEmail: string;
  loginUsername: string;
  passwordHash?: string;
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
}

export interface MenuModifier {
  id: string;
  name: string;
  price: number;
}

export type DietaryType = 'veg' | 'non_veg' | 'vegan' | 'gluten_free';

export interface MenuItem {
  id: string;
  vendorId: string;
  name: string;
  description: string;
  category: string;
  price: number;
  dietary: DietaryType;
  dietaryTags?: string[];
  imageUrl: string;
  available: boolean;
  prepTimeMins: number;
  modifiers: MenuModifier[];
  rating?: number;
  review?: string;
  badge?: string;
}

export type OrderStatus = 'placed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
export type OrderSource = 'qr' | 'pos_walkin' | 'pos_table';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type PaymentMode = 'cash' | 'upi' | 'card' | 'split';

export interface OrderItem {
  menuItemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  modifiers: { name: string; price: number }[];
  lineTotal: number;
  notes?: string;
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

