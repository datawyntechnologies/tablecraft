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
  SeoConfig,
  SidebarModuleKey,
  SpecialOffer,
  SuperAdminAccount,
  Vendor,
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
    analytics: true,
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

export function createInitialSeedState(): DatabaseState {
  const now = new Date().toISOString();
  const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

  const superAdmins: SuperAdminAccount[] = [
    {
      id: 'admin-1',
      email: 'admin@tablecraft.io',
      username: 'superadmin',
      name: 'Elena Vance (Platform Owner)',
      passwordHash: hashPassword('Admin@2026'),
    },
  ];

  const vendors: Vendor[] = [
    {
      id: 'v-osteria',
      slug: 'osteria-verde',
      status: 'active',
      loginEmail: 'osteria@tablecraft.io',
      loginUsername: 'osteria',
      passwordHash: hashPassword('Osteria@2026'),
      entitlements: {
        whatsappAlerts: true,
        emailAlerts: true,
        sidebarModules: allModulesEnabled(),
      },
      settings: {
        restaurantName: 'Osteria Verde',
        logoUrl: '',
        tagline: 'Wood-fired sourdough & handmade pasta in the heart of Koramangala',
        cuisineType: 'Casual Dining · Modern Italian',
        phone: '+91 98450 42110',
        supportEmail: 'ciao@osteriaverde.in',
        address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
        gstin: '29AABCO4819K1Z5',
        currencySymbol: '₹',
        taxPercentage: 5,
        primaryColor: '#F97316',
        secondaryColor: '#EA580C',
        themeMode: 'light',
        heroBannerUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
        openingHours: '11:30 AM – 11:30 PM Daily',
        vendorWhatsappEnabled: true,
        vendorEmailEnabled: true,
        orderTypes: defaultOrderTypes({ deliveryFee: 45, freeDeliveryAbove: 799 }),
        paymentMethods: defaultPaymentMethods('osteriaverde@upi'),
        seo: defaultVendorSeo(
          'Osteria Verde',
          'Casual Dining · Modern Italian',
          'Wood-fired sourdough & handmade pasta in the heart of Indiranagar, Bengaluru',
          '/src/assets/images/hero_bistro_banner_1796549760024.jpg'
        ),
        specialOffers: defaultVendorOffers('Osteria Verde', 'osteria-verde'),
        offerPopup: defaultVendorOfferPopup(
          'Osteria Verde',
          'osteria-verde',
          '/src/assets/images/dish_truffle_pasta_1796549761106.jpg'
        ),
      },
      createdAt: hoursAgo(240),
      updatedAt: now,
    },
    {
      id: 'v-kanso',
      slug: 'kanso-roasters',
      status: 'active',
      loginEmail: 'kanso@tablecraft.io',
      loginUsername: 'kanso',
      passwordHash: hashPassword('Kanso@2026'),
      entitlements: {
        whatsappAlerts: true,
        emailAlerts: false, // Disabled by Super Admin to demonstrate toggle enforcement
        sidebarModules: allModulesEnabled(),
      },
      settings: {
        restaurantName: 'Kanso Roasters',
        logoUrl: '',
        tagline: 'Single-origin pour overs, ceremonial matcha & laminated pastries',
        cuisineType: 'Specialty Café · Artisan Bakery',
        phone: '+91 98201 77412',
        supportEmail: 'hello@kansoroasters.in',
        address: '14 Chapel Road, Bandra West, Mumbai 400050',
        gstin: '27AAACK9182M1Z2',
        currencySymbol: '₹',
        taxPercentage: 5,
        primaryColor: '#1E293B',
        secondaryColor: '#0F766E',
        themeMode: 'light',
        heroBannerUrl: '/src/assets/images/hero_cafe_banner_1796549759877.jpg',
        openingHours: '7:30 AM – 9:30 PM Daily',
        vendorWhatsappEnabled: true,
        vendorEmailEnabled: false,
        orderTypes: defaultOrderTypes({ deliveryFee: 30, freeDeliveryAbove: 500, estimatedPickupMins: 10 }),
        paymentMethods: defaultPaymentMethods('kansoroasters@upi'),
        seo: defaultVendorSeo(
          'Kanso Roasters',
          'Specialty Café · Artisan Bakery',
          'Single-origin pour overs, ceremonial matcha & laminated pastries in Bandra West, Mumbai',
          '/src/assets/images/hero_cafe_banner_1796549759877.jpg'
        ),
        specialOffers: defaultVendorOffers('Kanso Roasters', 'kanso-roasters'),
        offerPopup: defaultVendorOfferPopup(
          'Kanso Roasters',
          'kanso-roasters',
          '/src/assets/images/dish_matcha_latte_1796549760961.jpg'
        ),
      },
      createdAt: hoursAgo(180),
      updatedAt: now,
    },
    {
      id: 'v-copper',
      slug: 'copper-brioche',
      status: 'active',
      loginEmail: 'copper@tablecraft.io',
      loginUsername: 'copper',
      passwordHash: hashPassword('Copper@2026'),
      entitlements: {
        whatsappAlerts: false, // Disabled by Super Admin
        emailAlerts: true,
        sidebarModules: allModulesEnabled({
          campaigns: false, // Disabled by Super Admin to demonstrate RBAC sidebar filtering
          analytics: false,
        }),
      },
      settings: {
        restaurantName: 'Copper & Brioche',
        logoUrl: '',
        tagline: 'Dry-aged double smash burgers, house pickles & craft sodas',
        cuisineType: 'QSR · Gourmet Burgers',
        phone: '+91 99102 33890',
        supportEmail: 'orders@copperbrioche.in',
        address: 'Shop 8, CyberHub Promenade, Gurugram 122002',
        gstin: '06AABCC7201L1Z9',
        currencySymbol: '₹',
        taxPercentage: 5,
        primaryColor: '#7C2D12',
        secondaryColor: '#D97706',
        themeMode: 'dark',
        heroBannerUrl: '/src/assets/images/dish_smash_burger_1796549761486.jpg',
        openingHours: '11:00 AM – 1:00 AM Daily',
        vendorWhatsappEnabled: false,
        vendorEmailEnabled: true,
        orderTypes: defaultOrderTypes({ deliveryFee: 35, freeDeliveryAbove: 499, estimatedPickupMins: 12 }),
        paymentMethods: defaultPaymentMethods('copperbrioche@upi'),
        seo: defaultVendorSeo(
          'Copper & Brioche',
          'QSR · Gourmet Burgers',
          'Dry-aged double smash burgers, house pickles & craft sodas in CyberHub, Gurugram',
          '/src/assets/images/dish_smash_burger_1796549761486.jpg'
        ),
        specialOffers: defaultVendorOffers('Copper & Brioche', 'copper-brioche'),
        offerPopup: defaultVendorOfferPopup(
          'Copper & Brioche',
          'copper-brioche',
          '/src/assets/images/dish_smash_burger_1796549761486.jpg'
        ),
      },
      createdAt: hoursAgo(120),
      updatedAt: now,
    },
  ];

  const tables: DiningTable[] = [
    // Osteria Verde (8 tables)
    { id: 't-o-1', vendorId: 'v-osteria', number: 'T1', label: 'Window Booth 1', capacity: 2, zone: 'Main Hall', status: 'occupied', activeOrderIds: ['ord-o-101'] },
    { id: 't-o-2', vendorId: 'v-osteria', number: 'T2', label: 'Window Booth 2', capacity: 4, zone: 'Main Hall', status: 'occupied', activeOrderIds: ['ord-o-102'] },
    { id: 't-o-3', vendorId: 'v-osteria', number: 'T3', label: 'Chef Counter', capacity: 2, zone: 'Kitchen Bar', status: 'vacant', activeOrderIds: [] },
    { id: 't-o-4', vendorId: 'v-osteria', number: 'T4', label: 'Center Table 4', capacity: 4, zone: 'Main Hall', status: 'occupied', activeOrderIds: ['ord-o-103'] },
    { id: 't-o-5', vendorId: 'v-osteria', number: 'T5', label: 'Family Table 5', capacity: 6, zone: 'Main Hall', status: 'vacant', activeOrderIds: [] },
    { id: 't-o-6', vendorId: 'v-osteria', number: 'T6', label: 'Olive Patio 1', capacity: 4, zone: 'Patio', status: 'vacant', activeOrderIds: [] },
    { id: 't-o-7', vendorId: 'v-osteria', number: 'T7', label: 'Olive Patio 2', capacity: 4, zone: 'Patio', status: 'vacant', activeOrderIds: [] },
    { id: 't-o-8', vendorId: 'v-osteria', number: 'T8', label: 'Private Alcove', capacity: 8, zone: 'Private', status: 'vacant', activeOrderIds: [] },

    // Kanso Roasters (6 tables)
    { id: 't-k-1', vendorId: 'v-kanso', number: 'T1', label: 'Espresso Bar 1', capacity: 2, zone: 'Counter', status: 'occupied', activeOrderIds: ['ord-k-201'] },
    { id: 't-k-2', vendorId: 'v-kanso', number: 'T2', label: 'Espresso Bar 2', capacity: 2, zone: 'Counter', status: 'vacant', activeOrderIds: [] },
    { id: 't-k-3', vendorId: 'v-kanso', number: 'T3', label: 'Travertine Table', capacity: 4, zone: 'Roastery', status: 'vacant', activeOrderIds: [] },
    { id: 't-k-4', vendorId: 'v-kanso', number: 'T4', label: 'Sunlit Bench', capacity: 4, zone: 'Roastery', status: 'vacant', activeOrderIds: [] },
    { id: 't-k-5', vendorId: 'v-kanso', number: 'T5', label: 'Courtyard 1', capacity: 2, zone: 'Courtyard', status: 'vacant', activeOrderIds: [] },
    { id: 't-k-6', vendorId: 'v-kanso', number: 'T6', label: 'Courtyard 2', capacity: 4, zone: 'Courtyard', status: 'vacant', activeOrderIds: [] },

    // Copper & Brioche (5 tables)
    { id: 't-c-1', vendorId: 'v-copper', number: 'T1', label: 'High Top 1', capacity: 2, zone: 'Express', status: 'occupied', activeOrderIds: ['ord-c-301'] },
    { id: 't-c-2', vendorId: 'v-copper', number: 'T2', label: 'High Top 2', capacity: 2, zone: 'Express', status: 'vacant', activeOrderIds: [] },
    { id: 't-c-3', vendorId: 'v-copper', number: 'T3', label: 'Booth A', capacity: 4, zone: 'Lounge', status: 'vacant', activeOrderIds: [] },
    { id: 't-c-4', vendorId: 'v-copper', number: 'T4', label: 'Booth B', capacity: 4, zone: 'Lounge', status: 'vacant', activeOrderIds: [] },
    { id: 't-c-5', vendorId: 'v-copper', number: 'T5', label: 'Pickup Counter', capacity: 2, zone: 'Takeaway', status: 'vacant', activeOrderIds: [] },
  ];

  const menuItems: MenuItem[] = [
    // Osteria Verde
    {
      id: 'm-o-1',
      vendorId: 'v-osteria',
      name: 'Black Truffle Tagliatelle',
      description: 'Handmade egg ribbon pasta tossed in aged Parmigiano emulsion and shaved Umbrian truffle.',
      category: 'Handmade Pasta',
      price: 680,
      dietary: 'veg',
      imageUrl: '/src/assets/images/dish_truffle_pasta_1796549761106.jpg',
      available: true,
      prepTimeMins: 14,
      modifiers: [
        { id: 'mod-o-1', name: 'Extra Shaved Truffle', price: 180 },
        { id: 'mod-o-2', name: 'Gluten-Free Pasta Swap', price: 90 },
        { id: 'mod-o-3', name: 'Burrata Crown', price: 160 },
      ],
    },
    {
      id: 'm-o-2',
      vendorId: 'v-osteria',
      name: 'San Marzano Margherita DOP',
      description: '48-hour fermented sourdough crust, crushed San Marzano tomatoes, fior di latte, sweet basil.',
      category: 'Wood-Fired Pizza',
      price: 590,
      dietary: 'veg',
      imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
      available: true,
      prepTimeMins: 12,
      modifiers: [
        { id: 'mod-o-4', name: 'Buffalo Mozzarella Upgrade', price: 140 },
        { id: 'mod-o-5', name: 'Chili Honey Drizzle', price: 45 },
      ],
    },
    {
      id: 'm-o-3',
      vendorId: 'v-osteria',
      name: 'Diavola & Roasted Garlic',
      description: 'Spicy Calabrian salami, charred red onions, smoked scamorza, wild oregano oil.',
      category: 'Wood-Fired Pizza',
      price: 690,
      dietary: 'non_veg',
      imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
      available: true,
      prepTimeMins: 12,
      modifiers: [
        { id: 'mod-o-6', name: 'Extra Calabrian Salami', price: 150 },
        { id: 'mod-o-7', name: 'Garlic Confit Dip', price: 60 },
      ],
    },
    {
      id: 'm-o-4',
      vendorId: 'v-osteria',
      name: 'Charred Broccolini & Stracciatella',
      description: 'Wood-roasted broccolini, toasted pine nuts, lemon zest, aged balsamic.',
      category: 'Small Plates',
      price: 410,
      dietary: 'gluten_free',
      imageUrl: '',
      available: true,
      prepTimeMins: 8,
      modifiers: [{ id: 'mod-o-8', name: 'Grilled Sourdough Side', price: 85 }],
    },
    {
      id: 'm-o-5',
      vendorId: 'v-osteria',
      name: 'Tiramisu Classico',
      description: 'Savoiardi soaked in single-origin espresso, whipped mascarpone zabaglione, Valrhona cocoa.',
      category: 'Dolci',
      price: 360,
      dietary: 'veg',
      imageUrl: '',
      available: true,
      prepTimeMins: 5,
      modifiers: [{ id: 'mod-o-9', name: 'Espresso Shot Pour', price: 70 }],
    },
    {
      id: 'm-o-6',
      vendorId: 'v-osteria',
      name: 'Blood Orange & Rosemary Spritz',
      description: 'Zero-proof botanical bitter, cold-pressed Sicilian blood orange, sparkling mineral water.',
      category: 'Beverages',
      price: 260,
      dietary: 'vegan',
      imageUrl: '',
      available: true,
      prepTimeMins: 4,
      modifiers: [],
    },

    // Kanso Roasters
    {
      id: 'm-k-1',
      vendorId: 'v-kanso',
      name: 'Iced Ceremonial Matcha Oat',
      description: 'First-harvest Uji matcha whisked to order over crystal ice and barista oat milk.',
      category: 'Signature Drinks',
      price: 340,
      dietary: 'vegan',
      imageUrl: '/src/assets/images/dish_matcha_latte_1796549760961.jpg',
      available: true,
      prepTimeMins: 4,
      modifiers: [
        { id: 'mod-k-1', name: 'Double Matcha Whisk', price: 90 },
        { id: 'mod-k-2', name: 'House Vanilla Bean Syrup', price: 40 },
      ],
    },
    {
      id: 'm-k-2',
      vendorId: 'v-kanso',
      name: 'Twice-Baked Almond Croissant',
      description: 'French cultured butter pastry filled with toasted marzipan frangipane and flaked almonds.',
      category: 'Viennoiserie',
      price: 280,
      dietary: 'veg',
      imageUrl: '/src/assets/images/dish_matcha_latte_1796549760961.jpg',
      available: true,
      prepTimeMins: 3,
      modifiers: [{ id: 'mod-k-3', name: 'Warmed with Cultured Butter', price: 30 }],
    },
    {
      id: 'm-k-3',
      vendorId: 'v-kanso',
      name: 'Ratnagiri Estate V60 Pour Over',
      description: 'Washed single-estate Arabica with notes of white peach, jasmine, and caramelized cane.',
      category: 'Filter Coffee',
      price: 250,
      dietary: 'vegan',
      imageUrl: '',
      available: true,
      prepTimeMins: 6,
      modifiers: [{ id: 'mod-k-4', name: 'Serve Over Japanese Flash Ice', price: 20 }],
    },
    {
      id: 'm-k-4',
      vendorId: 'v-kanso',
      name: 'Avocado & Furikake Sourdough Tartine',
      description: 'Country sourdough toast, smashed hass avocado, sesame furikake, pickled radish.',
      category: 'All-Day Plates',
      price: 420,
      dietary: 'vegan',
      imageUrl: '',
      available: true,
      prepTimeMins: 9,
      modifiers: [{ id: 'mod-k-5', name: 'Soft Poached Farm Egg', price: 70 }],
    },

    // Copper & Brioche
    {
      id: 'm-c-1',
      vendorId: 'v-copper',
      name: 'Double Copper Smash Burger',
      description: 'Two seared lacy beef patties, aged sharp cheddar, caramelized onions, house burger sauce on toasted brioche.',
      category: 'Smash Burgers',
      price: 440,
      dietary: 'non_veg',
      imageUrl: '/src/assets/images/dish_smash_burger_1796549761486.jpg',
      available: true,
      prepTimeMins: 9,
      modifiers: [
        { id: 'mod-c-1', name: 'Add Crispy Bacon', price: 90 },
        { id: 'mod-c-2', name: 'Extra Patty + Cheddar', price: 140 },
        { id: 'mod-c-3', name: 'Truffle Mayo Swap', price: 45 },
      ],
    },
    {
      id: 'm-c-2',
      vendorId: 'v-copper',
      name: 'Crispy Maitake Plant Smash',
      description: 'Crisp charred mushroom & black bean patty, smoked gouda, dill pickles, chipotle aioli.',
      category: 'Smash Burgers',
      price: 380,
      dietary: 'veg',
      imageUrl: '/src/assets/images/dish_smash_burger_1796549761486.jpg',
      available: true,
      prepTimeMins: 9,
      modifiers: [{ id: 'mod-c-4', name: 'Vegan Cheese Swap', price: 40 }],
    },
    {
      id: 'm-c-3',
      vendorId: 'v-copper',
      name: 'Rosemary Sea Salt Skin-On Fries',
      description: 'Double-fried Belgian cut potatoes tossed in crispy rosemary and Maldon sea salt.',
      category: 'Sides',
      price: 180,
      dietary: 'vegan',
      imageUrl: '',
      available: true,
      prepTimeMins: 5,
      modifiers: [{ id: 'mod-c-5', name: 'Aged Cheddar Queso Dip', price: 65 }],
    },
  ];

  const orders: Order[] = [
    {
      id: 'ord-o-101',
      vendorId: 'v-osteria',
      orderNumber: 'ORD-1041',
      source: 'qr',
      tableId: 't-o-1',
      tableNumber: 'T1',
      customerName: 'Aarav Mehta',
      customerPhone: '+91 98111 22334',
      customerEmail: 'aarav.mehta@example.com',
      items: [
        {
          menuItemId: 'm-o-1',
          name: 'Black Truffle Tagliatelle',
          qty: 1,
          unitPrice: 680,
          modifiers: [{ name: 'Extra Shaved Truffle', price: 180 }],
          lineTotal: 860,
        },
        {
          menuItemId: 'm-o-6',
          name: 'Blood Orange & Rosemary Spritz',
          qty: 2,
          unitPrice: 260,
          modifiers: [],
          lineTotal: 520,
        },
      ],
      subtotal: 1380,
      taxPercentage: 5,
      taxAmount: 69,
      discountAmount: 0,
      total: 1449,
      status: 'preparing',
      paymentStatus: 'unpaid',
      createdAt: minsAgo(11),
      updatedAt: minsAgo(7),
    },
    {
      id: 'ord-o-102',
      vendorId: 'v-osteria',
      orderNumber: 'ORD-1042',
      source: 'qr',
      tableId: 't-o-2',
      tableNumber: 'T2',
      customerName: 'Nisha Kapoor',
      customerPhone: '+91 98451 66778',
      customerEmail: 'nisha.k@example.com',
      items: [
        {
          menuItemId: 'm-o-2',
          name: 'San Marzano Margherita DOP',
          qty: 1,
          unitPrice: 590,
          modifiers: [{ name: 'Buffalo Mozzarella Upgrade', price: 140 }],
          lineTotal: 730,
        },
      ],
      subtotal: 730,
      taxPercentage: 5,
      taxAmount: 36.5,
      discountAmount: 0,
      total: 766.5,
      status: 'placed',
      paymentStatus: 'unpaid',
      createdAt: minsAgo(3),
      updatedAt: minsAgo(3),
    },
    {
      id: 'ord-o-103',
      vendorId: 'v-osteria',
      orderNumber: 'ORD-1043',
      source: 'pos_table',
      tableId: 't-o-4',
      tableNumber: 'T4',
      customerName: 'Rohan Nair',
      customerPhone: '+91 99001 55112',
      items: [
        {
          menuItemId: 'm-o-3',
          name: 'Diavola & Roasted Garlic',
          qty: 1,
          unitPrice: 690,
          modifiers: [],
          lineTotal: 690,
        },
        {
          menuItemId: 'm-o-5',
          name: 'Tiramisu Classico',
          qty: 2,
          unitPrice: 360,
          modifiers: [],
          lineTotal: 720,
        },
      ],
      subtotal: 1410,
      taxPercentage: 5,
      taxAmount: 70.5,
      discountAmount: 0,
      total: 1480.5,
      status: 'ready',
      paymentStatus: 'unpaid',
      createdAt: minsAgo(18),
      updatedAt: minsAgo(2),
    },
    {
      id: 'ord-o-100',
      vendorId: 'v-osteria',
      orderNumber: 'ORD-1039',
      source: 'qr',
      tableId: 't-o-6',
      tableNumber: 'T6',
      customerName: 'Aarav Mehta',
      customerPhone: '+91 98111 22334',
      customerEmail: 'aarav.mehta@example.com',
      items: [
        {
          menuItemId: 'm-o-2',
          name: 'San Marzano Margherita DOP',
          qty: 2,
          unitPrice: 590,
          modifiers: [],
          lineTotal: 1180,
        },
      ],
      subtotal: 1180,
      taxPercentage: 5,
      taxAmount: 59,
      discountAmount: 0,
      total: 1239,
      status: 'completed',
      paymentStatus: 'paid',
      paymentMode: 'upi',
      billId: 'bill-o-1',
      createdAt: hoursAgo(4),
      updatedAt: hoursAgo(3),
    },

    // Kanso Roasters
    {
      id: 'ord-k-201',
      vendorId: 'v-kanso',
      orderNumber: 'ORD-2015',
      source: 'qr',
      tableId: 't-k-1',
      tableNumber: 'T1',
      customerName: 'Meera Krishnan',
      customerPhone: '+91 98204 11990',
      items: [
        {
          menuItemId: 'm-k-1',
          name: 'Iced Ceremonial Matcha Oat',
          qty: 2,
          unitPrice: 340,
          modifiers: [],
          lineTotal: 680,
        },
        {
          menuItemId: 'm-k-2',
          name: 'Twice-Baked Almond Croissant',
          qty: 1,
          unitPrice: 280,
          modifiers: [],
          lineTotal: 280,
        },
      ],
      subtotal: 960,
      taxPercentage: 5,
      taxAmount: 48,
      discountAmount: 0,
      total: 1008,
      status: 'preparing',
      paymentStatus: 'unpaid',
      createdAt: minsAgo(6),
      updatedAt: minsAgo(4),
    },

    // Copper & Brioche
    {
      id: 'ord-c-301',
      vendorId: 'v-copper',
      orderNumber: 'ORD-3008',
      source: 'qr',
      tableId: 't-c-1',
      tableNumber: 'T1',
      customerName: 'Kabir Malhotra',
      customerEmail: 'kabir.m@example.com',
      items: [
        {
          menuItemId: 'm-c-1',
          name: 'Double Copper Smash Burger',
          qty: 2,
          unitPrice: 440,
          modifiers: [{ name: 'Add Crispy Bacon', price: 90 }],
          lineTotal: 1060,
        },
        {
          menuItemId: 'm-c-3',
          name: 'Rosemary Sea Salt Skin-On Fries',
          qty: 1,
          unitPrice: 180,
          modifiers: [],
          lineTotal: 180,
        },
      ],
      subtotal: 1240,
      taxPercentage: 5,
      taxAmount: 62,
      discountAmount: 0,
      total: 1302,
      status: 'placed',
      paymentStatus: 'unpaid',
      createdAt: minsAgo(2),
      updatedAt: minsAgo(2),
    },
  ];

  const bills: Bill[] = [
    {
      id: 'bill-o-1',
      vendorId: 'v-osteria',
      billNumber: 'INV-2026-1039',
      tableId: 't-o-6',
      tableNumber: 'T6',
      orderIds: ['ord-o-100'],
      customerName: 'Aarav Mehta',
      customerPhone: '+91 98111 22334',
      customerEmail: 'aarav.mehta@example.com',
      items: [
        {
          menuItemId: 'm-o-2',
          name: 'San Marzano Margherita DOP',
          qty: 2,
          unitPrice: 590,
          modifiers: [],
          lineTotal: 1180,
        },
      ],
      subtotal: 1180,
      discountAmount: 0,
      taxPercentage: 5,
      taxAmount: 59,
      total: 1239,
      paymentMode: 'upi',
      vendorSnapshot: {
        restaurantName: 'Osteria Verde',
        address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
        gstin: '29AABCO4819K1Z5',
        phone: '+91 98450 42110',
        currencySymbol: '₹',
      },
      createdAt: hoursAgo(3),
    },
  ];

  const customers: Customer[] = [
    {
      id: 'cust-o-1',
      vendorId: 'v-osteria',
      name: 'Aarav Mehta',
      phone: '+91 98111 22334',
      email: 'aarav.mehta@example.com',
      visitCount: 5,
      totalSpend: 6840,
      lastVisitAt: minsAgo(11),
      favoriteDishes: { 'Black Truffle Tagliatelle': 4, 'San Marzano Margherita DOP': 3 },
      tags: ['VIP', 'Repeat'],
      createdAt: hoursAgo(200),
    },
    {
      id: 'cust-o-2',
      vendorId: 'v-osteria',
      name: 'Nisha Kapoor',
      phone: '+91 98451 66778',
      email: 'nisha.k@example.com',
      visitCount: 2,
      totalSpend: 1980,
      lastVisitAt: minsAgo(3),
      favoriteDishes: { 'San Marzano Margherita DOP': 2 },
      tags: ['Repeat'],
      createdAt: hoursAgo(72),
    },
    {
      id: 'cust-o-3',
      vendorId: 'v-osteria',
      name: 'Rohan Nair',
      phone: '+91 99001 55112',
      visitCount: 1,
      totalSpend: 1480.5,
      lastVisitAt: minsAgo(18),
      favoriteDishes: { 'Diavola & Roasted Garlic': 1, 'Tiramisu Classico': 2 },
      tags: ['New'],
      createdAt: minsAgo(18),
    },
    {
      id: 'cust-k-1',
      vendorId: 'v-kanso',
      name: 'Meera Krishnan',
      phone: '+91 98204 11990',
      visitCount: 4,
      totalSpend: 3620,
      lastVisitAt: minsAgo(6),
      favoriteDishes: { 'Iced Ceremonial Matcha Oat': 5, 'Twice-Baked Almond Croissant': 3 },
      tags: ['VIP', 'Repeat'],
      createdAt: hoursAgo(140),
    },
    {
      id: 'cust-c-1',
      vendorId: 'v-copper',
      name: 'Kabir Malhotra',
      email: 'kabir.m@example.com',
      visitCount: 3,
      totalSpend: 3180,
      lastVisitAt: minsAgo(2),
      favoriteDishes: { 'Double Copper Smash Burger': 4 },
      tags: ['Repeat'],
      createdAt: hoursAgo(90),
    },
  ];

  const makeTemplates = (vendorId: string, name: string): NotificationTemplate[] => [
    {
      id: `tpl-${vendorId}-wa-confirm`,
      vendorId,
      key: 'order_confirmation',
      name: 'Order Confirmation',
      channel: 'whatsapp',
      body: `Hi {{customerName}}, your order {{orderNumber}} at ${name} (Table {{tableNumber}}) is confirmed! Total: {{total}}. Track live: {{trackerUrl}}`,
    },
    {
      id: `tpl-${vendorId}-wa-status`,
      vendorId,
      key: 'status_update',
      name: 'Live Status Update',
      channel: 'whatsapp',
      body: `Update from ${name}: Order {{orderNumber}} is now *{{statusLabel}}*.`,
    },
    {
      id: `tpl-${vendorId}-em-confirm`,
      vendorId,
      key: 'order_confirmation',
      name: 'Email Order Confirmation',
      channel: 'email',
      subject: `${name} — Order {{orderNumber}} Confirmed`,
      body: `Hello {{customerName}}, we have received your order {{orderNumber}} for {{total}}. You can follow live preparation updates at {{trackerUrl}}.`,
    },
    {
      id: `tpl-${vendorId}-em-invoice`,
      vendorId,
      key: 'digital_invoice',
      name: 'Digital GST Invoice',
      channel: 'email',
      subject: `Your receipt from ${name} ({{billNumber}})`,
      body: `Thank you for dining with ${name}, {{customerName}}! Invoice {{billNumber}} for {{total}} paid via {{paymentMode}}.`,
    },
  ];

  const notificationTemplates: NotificationTemplate[] = [
    ...makeTemplates('v-osteria', 'Osteria Verde'),
    ...makeTemplates('v-kanso', 'Kanso Roasters'),
    ...makeTemplates('v-copper', 'Copper & Brioche'),
  ];

  const notificationLogs: NotificationLog[] = [
    {
      id: 'nlog-1',
      vendorId: 'v-osteria',
      orderId: 'ord-o-101',
      channel: 'whatsapp',
      recipient: '+91 98111 22334',
      templateName: 'Order Confirmation',
      messagePreview: 'Hi Aarav Mehta, your order ORD-1041 at Osteria Verde (Table T1) is confirmed! Total: ₹1,449.00.',
      status: 'sent',
      createdAt: minsAgo(11),
    },
    {
      id: 'nlog-2',
      vendorId: 'v-osteria',
      orderId: 'ord-o-101',
      channel: 'email',
      recipient: 'aarav.mehta@example.com',
      subject: 'Osteria Verde — Order ORD-1041 Confirmed',
      templateName: 'Email Order Confirmation',
      messagePreview: 'Hello Aarav Mehta, we have received your order ORD-1041 for ₹1,449.00.',
      status: 'sent',
      createdAt: minsAgo(11),
    },
    {
      id: 'nlog-3',
      vendorId: 'v-kanso',
      orderId: 'ord-k-201',
      channel: 'whatsapp',
      recipient: '+91 98204 11990',
      templateName: 'Order Confirmation',
      messagePreview: 'Hi Meera Krishnan, your order ORD-2015 at Kanso Roasters (Table T1) is confirmed! Total: ₹1,008.00.',
      status: 'sent',
      createdAt: minsAgo(6),
    },
  ];

  const campaigns: Campaign[] = [
    {
      id: 'camp-o-1',
      vendorId: 'v-osteria',
      title: 'Weekend Truffle Tasting Preview',
      channel: 'whatsapp',
      targetTag: 'VIP',
      message: 'Ciao {{customerName}}! Early access to our winter white truffle menu this Friday at Osteria Verde.',
      sentCount: 1,
      skippedCount: 0,
      createdAt: hoursAgo(26),
    },
  ];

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
  };
}

export function defaultPlatformSettings(): PlatformSettings {
  return {
    companyName: 'TableCraft',
    logoUrl: '',
    tagline: 'Multi-Tenant Hospitality OS · QR Menus, Real-Time KOT, POS & CRM',
    location: '100 Feet Road, Indiranagar, Bengaluru 560038, India',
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

