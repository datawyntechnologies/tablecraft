import type {
  Bill,
  Campaign,
  Customer,
  DiningTable,
  MenuItem,
  NotificationLog,
  NotificationTemplate,
  Order,
  OrderTypeConfig,
  OfferPopupConfig,
  PaymentMethodsConfig,
  PlatformSettings,
  Review,
  SeoConfig,
  SidebarModuleKey,
  SpecialOffer,
  SuperAdminAccount,
  Vendor,
  VendorRole,
  VendorUser,
} from '../src/shared/types.js';
import { hashPassword } from './auth.js';

export interface DatabaseState {
  platformSettings: PlatformSettings;
  superAdmins: SuperAdminAccount[];
  vendors: Vendor[];
  tables: DiningTable[];
  menuItems: MenuItem[];
  orders: Order[];
  bills: Bill[];
  customers: Customer[];
  notificationTemplates: NotificationTemplate[];
  notificationLogs: NotificationLog[];
  campaigns: Campaign[];
  reviews: Review[];
  vendorRoles: VendorRole[];
  vendorUsers: VendorUser[];
}

export function allModulesEnabled(overrides: Partial<Record<SidebarModuleKey, boolean>> = {}): Record<SidebarModuleKey, boolean> {
  return {
    overview: true,
    live_orders: true,
    pos_billing: true,
    menu: true,
    qr_tables: true,
    crm: true,
    campaigns: true,
    offers: true,
    reviews: true,
    analytics: true,
    users: true,
    settings: true,
    ...overrides,
  };
}

export function defaultOrderTypes(overrides: Partial<OrderTypeConfig> = {}): OrderTypeConfig {
  return {
    dineIn: true,
    takeaway: true,
    delivery: true,
    deliveryFee: 40,
    freeDeliveryAbove: 600,
    estimatedPickupMins: 15,
    estimatedDeliveryMins: 35,
    ...overrides,
  };
}

export function defaultPaymentMethods(upiId = '', overrides: Partial<PaymentMethodsConfig> = {}): PaymentMethodsConfig {
  return {
    cash: true,
    card: true,
    upi: true,
    upiId,
    gatewayProvider: 'auto',
    ...overrides,
  };
}

export function defaultVendorSeo(
  name: string,
  cuisine: string,
  tagline: string,
  heroUrl: string
): SeoConfig {
  return {
    metaTitle: `${name} — ${cuisine} | Order Dine-In, Takeaway & Delivery`,
    metaDescription: `${tagline}. Browse our live digital menu and order online for Dine-In, Takeaway, or Delivery with Cash, Card, or UPI.`,
    keywords: `${name}, ${cuisine}, QR menu, online ordering, dine in, takeaway, delivery`,
    ogTitle: `${name} — Digital Menu & Online Ordering`,
    ogDescription: `${tagline}. Order directly for Dine-In, Takeaway, or Home Delivery.`,
    ogImageUrl: heroUrl,
    robotsIndex: true,
    structuredDataEnabled: true,
  };
}

export function defaultVendorOffers(name: string, slug: string): SpecialOffer[] {
  const prefix = slug.split('-')[0].toUpperCase().slice(0, 6) || 'DEAL';
  return [
    {
      id: `off-${slug}-1`,
      title: 'Flat 20% Off',
      subtitle: `Save on orders above ₹599 at ${name}`,
      code: `${prefix}20`,
      discountType: 'percent',
      discountValue: 20,
      minOrder: 599,
      accentColor: '#14532D',
      active: true,
    },
    {
      id: `off-${slug}-2`,
      title: '₹120 Instant Cashback',
      subtitle: 'Valid on Takeaway & Delivery above ₹750',
      code: `${prefix}120`,
      discountType: 'flat',
      discountValue: 120,
      minOrder: 750,
      accentColor: '#B45309',
      active: true,
    },
    {
      id: `off-${slug}-3`,
      title: '₹75 Off Quick Bite',
      subtitle: 'Applicable on orders above ₹349',
      code: 'QUICK75',
      discountType: 'flat',
      discountValue: 75,
      minOrder: 349,
      accentColor: '#0F766E',
      active: true,
    },
  ];
}

export function defaultVendorOfferPopup(name: string, slug: string, heroUrl: string): OfferPopupConfig {
  const prefix = slug.split('-')[0].toUpperCase().slice(0, 6) || 'SAVE';
  return {
    enabled: true,
    kicker: "Chef's Special Deal",
    title: `Flat 20% Off your order at ${name}`,
    description: 'Enjoy instant savings on Dine-In, Takeaway, and Delivery orders above ₹599.',
    code: `${prefix}20`,
    discountType: 'percent',
    discountValue: 20,
    minOrder: 599,
    ctaLabel: 'Claim 20% Off',
    imageUrl: heroUrl,
    delaySeconds: 10,
  };
}

function rolePerms(modules: Partial<Record<string, string[]>>): VendorRole['permissions'] {
  const out: VendorRole['permissions'] = {};
  for (const [mod, actions] of Object.entries(modules)) {
    out[mod as keyof VendorRole['permissions']] = actions;
  }
  return out;
}

// Default starter roles created lazily for every vendor (first Users & Roles visit).
export function defaultVendorRoles(vendorId: string): VendorRole[] {
  const now = new Date().toISOString();
  const crud = ['view', 'create', 'edit', 'delete'];
  const viewEdit = ['view', 'edit'];
  const viewCreateEdit = ['view', 'create', 'edit'];
  const ordersFull = ['view', 'create', 'edit', 'update_status', 'delete'];
  return [
    {
      id: `role-${vendorId}-manager`,
      vendorId,
      name: 'Manager',
      isSystem: true,
      permissions: rolePerms({
        dashboard: ['view'],
        orders: ordersFull,
        menu: crud,
        categories: crud,
        tables_qr: crud,
        pos: ['view', 'create', 'edit', 'delete'],
        crm: crud,
        reviews: ['view', 'approve', 'hide', 'reply', 'delete'],
        offers: crud,
        analytics: ['view', 'export'],
        settings: viewEdit,
      }),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `role-${vendorId}-cashier`,
      vendorId,
      name: 'Cashier',
      isSystem: true,
      permissions: rolePerms({
        dashboard: ['view'],
        orders: ['view', 'create', 'update_status'],
        pos: viewCreateEdit,
        crm: ['view', 'create', 'edit'],
        reviews: ['view'],
        analytics: ['view'],
      }),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `role-${vendorId}-kitchen`,
      vendorId,
      name: 'Kitchen Staff',
      isSystem: true,
      permissions: rolePerms({
        dashboard: ['view'],
        orders: ['view', 'update_status'],
        menu: ['view'],
      }),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createInitialSeedState(): DatabaseState {
  // No credentials are embedded in source. A platform admin is only seeded
  // when SUPER_ADMIN_* env vars are present at first boot; otherwise the
  // array stays empty and scripts/provisionSuperAdmin.js is used instead.
  const superAdmins: SuperAdminAccount[] = [];
  const adminEmail = process.env.SUPER_ADMIN_EMAIL?.trim();
  const adminUsername = process.env.SUPER_ADMIN_USERNAME?.trim();
  const adminPassword = process.env.SUPER_ADMIN_PASSWORD;
  const adminName = process.env.SUPER_ADMIN_NAME?.trim();
  if (adminEmail && adminUsername && adminPassword && adminName) {
    superAdmins.push({
      id: 'admin-1',
      email: adminEmail,
      username: adminUsername,
      name: adminName,
      passwordHash: hashPassword(adminPassword),
    });
  }

  const vendors: Vendor[] = [];
  const tables: DiningTable[] = [];
  const menuItems: MenuItem[] = [];
  const orders: Order[] = [];
  const bills: Bill[] = [];
  const customers: Customer[] = [];
  const notificationTemplates: NotificationTemplate[] = [];
  const notificationLogs: NotificationLog[] = [];
  const campaigns: Campaign[] = [];
  const reviews: Review[] = [];
  const vendorRoles: VendorRole[] = [];
  const vendorUsers: VendorUser[] = [];

  return {
    platformSettings: defaultPlatformSettings(),
    superAdmins,
    vendors,
    tables,
    menuItems,
    orders,
    bills,
    customers,
    notificationTemplates,
    notificationLogs,
    campaigns,
    reviews,
    vendorRoles,
    vendorUsers,
  };
}

export function defaultPlatformSettings(): PlatformSettings {
  return {
    companyName: 'TableCraft',
    logoUrl: '',
    tagline: 'Multi-Tenant Hospitality OS · QR Menus, Real-Time KOT, POS & CRM',
    location: '',
    address: '',
    primaryColor: '#F97316',
    secondaryColor: '#EA580C',
    contactEmail: 'hello@tablecraft.io',
    contactPhone: '+91 80 4123 8900',
    socialLinks: {
      website: 'https://tablecraft.io',
      instagram: 'https://instagram.com/tablecraft',
      twitter: 'https://x.com/tablecraft',
      linkedin: 'https://linkedin.com/company/tablecraft',
      facebook: '',
    },
    seo: {
      metaTitle: 'TableCraft — Restaurant POS, QR Menu & Multi-Vendor OS',
      metaDescription:
        'Multi-vendor restaurant SaaS platform for Dine-In, Takeaway & Delivery with dynamic QR menus, real-time KOT, Cash/Card/UPI POS billing & CRM.',
      keywords:
        'restaurant POS, QR digital menu, multi-vendor restaurant SaaS, dine in takeaway delivery, KOT system, restaurant CRM',
      ogTitle: 'TableCraft — Restaurant POS, QR Menu & Ordering Platform',
      ogDescription:
        'Launch branded QR menus for Dine-In, Takeaway, and Delivery with real-time KOT, Cash/Card/UPI payments, and built-in CRM.',
      ogImageUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
      canonicalUrl: '',
      robotsIndex: true,
      structuredDataEnabled: true,
    },
    specialOffers: [
      {
        id: 'plat-off-1',
        title: 'Flat 20% Off Direct Orders',
        subtitle: 'Order directly from partner restaurants for Dine-In, Takeaway or Delivery',
        code: 'DIRECT20',
        discountType: 'percent',
        discountValue: 20,
        minOrder: 499,
        accentColor: '#0F766E',
        active: true,
      },
      {
        id: 'plat-off-2',
        title: 'Zero Commission Dining',
        subtitle: 'Instant QR ordering with UPI, Card & Cash checkout',
        code: 'FRESH100',
        discountType: 'flat',
        discountValue: 100,
        minOrder: 699,
        accentColor: '#B45309',
        active: true,
      },
    ],
    offerPopup: {
      enabled: true,
      kicker: 'Featured Partner Offer',
      title: 'Save up to 20% on Direct Restaurant Orders',
      description: 'Browse live partner menus and apply offer codes directly at checkout with instant UPI or Cash payment.',
      code: 'DIRECT20',
      discountType: 'percent',
      discountValue: 20,
      minOrder: 499,
      ctaLabel: 'Explore Live Menus',
      imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
      delaySeconds: 12,
    },
    updatedAt: new Date().toISOString(),
  };
}

