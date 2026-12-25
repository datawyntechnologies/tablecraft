import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  CalendarCheck,
  Check,
  Clock,
  CreditCard,
  Flame,
  QrCode,
  Search,
  ShoppingBag,
  Star,
  Tag,
  Users,
  Utensils,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { OrderType } from '../shared/types';
import { OfferPopupModal } from '../components/OfferPopupModal';
import {
  PublicMobileBottomNav,
  PublicWebsiteFooter,
  PublicWebsiteNavbar,
} from '../components/PublicWebsiteShell';
import { SeoHead } from '../components/SeoHead';
import { PricingSection } from '../components/PricingSection';
import { useDemoCtaEnabled, useDemoEnquiry } from '../context/DemoEnquiryContext';
import { usePlatform } from '../context/PlatformContext';

const OFFER_FALLBACK_IMAGES = [
  '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
  '/src/assets/images/dish_smash_burger_1796549761486.jpg',
  '/src/assets/images/dish_truffle_pasta_1796549761106.jpg',
  '/src/assets/images/dish_matcha_latte_1796549760961.jpg',
];

export default function LandingPage() {
  const { platform, vendors, vendorsLoading: loading, saasPublic } = usePlatform();
  const { openDemoEnquiry } = useDemoEnquiry();
  const heroDemoEnabled = useDemoCtaEnabled('hero');
  const [offerPopupOpen, setOfferPopupOpen] = useState(false);
  const [heroOfferDismissed, setHeroOfferDismissed] = useState(false);
  const [selectedMode, setSelectedMode] = useState<OrderType>('dine_in');
  const [selectedPromoCode, setSelectedPromoCode] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Timed dwell + interaction trigger for platform-wide offer popup
  useEffect(() => {
    const pop = platform.offerPopup;
    if (!pop?.enabled) return;
    const sessionKey = 'tc_platform_popup_shown';
    if (typeof window !== 'undefined' && sessionStorage.getItem(sessionKey)) return;

    const minDelayMs = Math.max(10, pop.delaySeconds || 12) * 1000;
    let timerDone = false;
    let userInteracted = false;

    const tryOpen = () => {
      if (!timerDone || !userInteracted) return;
      if (typeof window !== 'undefined') {
        if (sessionStorage.getItem(sessionKey)) return;
        sessionStorage.setItem(sessionKey, '1');
      }
      setOfferPopupOpen(true);
    };

    const timer = setTimeout(() => {
      timerDone = true;
      tryOpen();
    }, minDelayMs);

    const markIntent = () => {
      userInteracted = true;
      tryOpen();
    };

    window.addEventListener('scroll', markIntent, { passive: true, once: true });
    window.addEventListener('pointerdown', markIntent, { passive: true, once: true });

    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', markIntent);
      window.removeEventListener('pointerdown', markIntent);
    };
  }, [platform.offerPopup]);

  const structuredData = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const sameAs = Object.values(platform.socialLinks).filter(
      (link): link is string => Boolean(link && link.trim())
    );
    return {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          name: platform.companyName,
          description: platform.tagline,
          url: origin || platform.socialLinks.website || undefined,
          email: platform.contactEmail,
          telephone: platform.contactPhone,
          address: {
            '@type': 'PostalAddress',
            streetAddress: platform.location,
          },
          sameAs: sameAs.length > 0 ? sameAs : undefined,
        },
        {
          '@type': 'SoftwareApplication',
          name: platform.companyName,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          description:
            platform.seo?.metaDescription ||
            `${platform.companyName} combines QR dining, takeaway, delivery ordering, POS billing (Cash, Card, UPI), KOT kitchen display, and CRM.`,
          featureList: [
            'Dine-In, Takeaway, and Delivery Ordering',
            'Cash, Card, and UPI Checkout and POS Settlement',
            'SEO-Friendly Restaurant Websites with Schema Markup',
            'Customizable Special Offers & Offer Popup Cards',
            'Role-Based Multi-Vendor Access Control',
            'Real-Time Kitchen Order Tickets and Table Management',
          ],
        },
      ],
    };
  }, [platform]);

  const activePlatformOffers = (platform.specialOffers || []).filter((o) => o.active);
  const popupCfg = platform.offerPopup;

  const filteredVendors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.settings.restaurantName.toLowerCase().includes(q) ||
        v.settings.cuisineType.toLowerCase().includes(q) ||
        v.settings.tagline.toLowerCase().includes(q)
    );
  }, [vendors, searchQuery]);

  const handleModeClick = (mode: OrderType) => {
    setSelectedMode(mode);
    document.getElementById('storefronts')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSelectPromo = (code: string) => {
    setSelectedPromoCode(code);
    document.getElementById('storefronts')?.scrollIntoView({ behavior: 'smooth' });
  };

  const platformSteps = [
    {
      num: '1',
      icon: UtensilsCrossed,
      title: 'Easy Ordering',
      body: 'Dine-In QR, Takeaway & Delivery in one menu',
    },
    {
      num: '2',
      icon: CreditCard,
      title: 'Secure Payments',
      body: 'Instant Cash, Card & UPI checkout',
    },
    {
      num: '3',
      icon: Clock,
      title: 'Live Tracking',
      body: 'Real-time kitchen & order status updates',
    },
    {
      num: '4',
      icon: Tag,
      title: 'Great Offers',
      body: 'Curated deals & instant promo popups',
    },
  ];

  const heroBadgeText = popupCfg
    ? popupCfg.discountType === 'percent'
      ? `Flat ${popupCfg.discountValue}% OFF`
      : `Flat ₹${popupCfg.discountValue} OFF`
    : 'Flat 20% OFF';

  return (
    <div id="top" className="min-h-screen w-full max-w-full overflow-x-clip bg-[#FAF6F0] text-stone-900 flex flex-col">
      <SeoHead
        seo={platform.seo}
        siteName={platform.companyName}
        defaultTitle={`${platform.companyName} — ${platform.tagline}`}
        defaultDescription="Multi-vendor restaurant SaaS featuring Dine-In, Takeaway & Delivery ordering, Cash/Card/UPI POS billing, live KOT, CRM, and SEO-friendly menus."
        structuredData={structuredData}
      />

      <PublicWebsiteNavbar
        onSearchClick={() => {
          setSearchOpen(true);
          document.getElementById('storefronts')?.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => searchInputRef.current?.focus(), 250);
        }}
      />

      <main className="flex-1 w-full min-w-0 pb-16 md:pb-0">
        {/* Dark Atmospheric Hero Banner + Mode Cards + Floating Offer Card */}
        <section className="relative bg-[#121110] text-white overflow-hidden w-full">
          <img
            src="/src/assets/images/hero_bistro_banner_1796549760024.jpg"
            alt={`${platform.companyName} dining and food ordering backdrop`}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#121110]/95 via-[#121110]/75 to-[#121110]/35"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#121110] via-transparent to-[#121110]/40"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-14">
            <div className="grid lg:grid-cols-12 gap-8 items-center">
              {/* Left Column */}
              <div className="lg:col-span-7 min-w-0 space-y-5 sm:space-y-6">
                <div className="space-y-2.5">
                  <h1
                    className="font-display font-bold tracking-tight text-white leading-[1.05] text-balance max-w-xl"
                    style={{ fontSize: 'clamp(2.05rem, 4.3vw, 3.65rem)' }}
                  >
                    Great Food, Great Mood!
                  </h1>
                  <p className="text-sm sm:text-base text-stone-200 font-medium">
                    Dine-In · Takeaway · Delivery
                  </p>
                </div>

                {/* 3 Glassmorphic Mode Cards */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3.5 max-w-[440px]">
                  {[
                    {
                      key: 'dine_in' as const,
                      label: 'Dine-In',
                      sub: 'Scan QR',
                      icon: QrCode,
                    },
                    {
                      key: 'takeaway' as const,
                      label: 'Takeaway',
                      sub: 'Pick Up',
                      icon: ShoppingBag,
                    },
                    {
                      key: 'delivery' as const,
                      label: 'Delivery',
                      sub: 'At Your Door',
                      icon: Bike,
                    },
                  ].map((mode) => {
                    const active = selectedMode === mode.key;
                    return (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => handleModeClick(mode.key)}
                        className={`min-w-0 rounded-2xl p-2.5 sm:p-4 text-center backdrop-blur-md border transition-all cursor-pointer ${
                          active
                            ? 'bg-white/18 border-[var(--tc-primary)] ring-1 ring-[var(--tc-primary)]/60 shadow-lg'
                            : 'bg-white/10 hover:bg-white/15 border-white/15'
                        }`}
                      >
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[var(--tc-primary)] text-white mx-auto flex items-center justify-center mb-2 shadow-sm">
                          <mode.icon className="w-4 h-4 sm:w-5 sm:h-5" />
                        </div>
                        <p className="font-display font-bold text-xs sm:text-sm text-white leading-tight truncate">
                          {mode.label}
                        </p>
                        <p className="text-[10px] sm:text-[11px] text-stone-300 mt-0.5 truncate">
                          {mode.sub}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* 3-Column Metrics Row */}
                <div className="flex flex-wrap items-center gap-6 sm:gap-9 pt-2 border-t border-white/15 max-w-[440px]">
                  <div className="flex items-center gap-2">
                    <Utensils className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                    <div>
                      <p className="font-mono text-sm sm:text-base font-bold text-white tabular-nums leading-none">
                        {Math.max(vendors.length, 3)}+
                      </p>
                      <p className="text-[11px] text-stone-300 mt-0.5">Restaurants</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                    <div>
                      <p className="font-mono text-sm sm:text-base font-bold text-white tabular-nums leading-none">
                        1M+
                      </p>
                      <p className="text-[11px] text-stone-300 mt-0.5">Happy Guests</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Star className="w-4 h-4 text-[var(--tc-primary)] fill-[var(--tc-primary)] shrink-0" />
                    <div>
                      <p className="font-mono text-sm sm:text-base font-bold text-white tabular-nums leading-none">
                        4.8
                      </p>
                      <p className="text-[11px] text-stone-300 mt-0.5">Rating</p>
                    </div>
                  </div>
                </div>

                {/* Hero demo CTA (admin-configurable placement) */}
                {heroDemoEnabled && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => openDemoEnquiry({ source: 'hero' })}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white text-stone-950 text-xs sm:text-sm font-bold hover:bg-stone-100 transition-colors cursor-pointer shadow-lg"
                    >
                      <CalendarCheck className="w-4 h-4 text-[var(--tc-primary)]" />
                      {saasPublic?.landing.demoCtaText || 'Get Free Demo'}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: Floating Special Offer Popup Preview Card on Desktop */}
              <div className="lg:col-span-5 hidden lg:flex justify-end items-center">
                {popupCfg?.enabled && !heroOfferDismissed ? (
                  <div className="w-full max-w-[330px] rounded-2xl bg-white text-stone-900 overflow-hidden shadow-2xl border border-white/20">
                    <div className="relative h-40 bg-[#141416]">
                      <img
                        src={
                          popupCfg.imageUrl ||
                          '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg'
                        }
                        alt={popupCfg.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15 p-3.5 flex flex-col justify-between text-white">
                        <div className="flex items-start justify-between gap-2">
                          <span className="inline-block px-2.5 py-1 rounded-md bg-[var(--tc-primary)] text-white text-[11px] font-bold shadow-sm">
                            {popupCfg.kicker || 'Special Offer!'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setHeroOfferDismissed(true)}
                            aria-label="Dismiss offer preview"
                            className="w-7 h-7 rounded-full bg-white/90 hover:bg-white text-stone-900 flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div>
                          <p className="font-display text-2xl font-bold leading-tight tabular-nums">
                            {heroBadgeText}
                          </p>
                          <p className="text-xs text-white/90 line-clamp-1 mt-0.5">
                            {popupCfg.title}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div className="py-2 px-3 rounded-xl bg-[#FAF6F0] border border-dashed border-stone-300 text-center text-xs text-stone-700">
                        Use Code:{' '}
                        <span className="font-mono font-bold text-stone-950">
                          {popupCfg.code || 'DIRECT20'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectPromo(popupCfg.code || 'DIRECT20')}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] hover:brightness-105 text-white text-xs font-bold cursor-pointer transition-all shadow-sm shadow-orange-500/20"
                      >
                        Order Now
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="w-full max-w-[330px] rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-6 text-white space-y-3">
                    <p className="text-xs font-semibold text-[var(--tc-primary)] uppercase tracking-wider">
                      Instant Hospitality OS
                    </p>
                    <p className="font-display text-xl font-bold leading-snug">
                      Scan table QR, pick up takeaway, or order doorstep delivery.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        to="/vendor/login"
                        className="px-4 py-2 rounded-xl bg-[var(--tc-primary)] text-white text-xs font-bold hover:brightness-105"
                      >
                        Vendor Console
                      </Link>
                      {popupCfg?.enabled && (
                        <button
                          type="button"
                          onClick={() => setHeroOfferDismissed(false)}
                          className="px-4 py-2 rounded-xl bg-white/15 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer"
                        >
                          Show Offer
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Featured Offers & Our Restaurants Split Section (Warm Cream Canvas) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-8">
          {selectedPromoCode && (
            <div className="px-4 py-2.5 rounded-2xl bg-white border border-orange-200 flex items-center justify-between gap-3 text-xs sm:text-sm shadow-xs">
              <div className="flex items-center gap-2 text-stone-800">
                <Check className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                <span>
                  Promo code{' '}
                  <strong className="font-mono text-stone-950">{selectedPromoCode}</strong>{' '}
                  selected — tap <strong>Order Now</strong> on any restaurant below to apply it.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPromoCode('')}
                className="text-xs font-semibold text-stone-500 hover:text-stone-900 cursor-pointer shrink-0"
              >
                Clear
              </button>
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-7 sm:gap-8 items-start">
            {/* Left: Featured Offers */}
            <div id="offers" className="lg:col-span-6 min-w-0 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 flex items-center gap-2 min-w-0">
                  <Flame className="w-5 h-5 text-[var(--tc-primary)] fill-[var(--tc-primary)] shrink-0" />
                  <span className="truncate">Featured Offers</span>
                </h2>
                <Link
                  to="/offers"
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[var(--tc-primary)] hover:text-[var(--tc-secondary)] whitespace-nowrap shrink-0"
                >
                  <span>View All</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {activePlatformOffers.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white border border-stone-200 text-xs text-stone-500">
                  Special dining offers configured in Admin Settings will appear here.
                </div>
              ) : (
                <div className="w-full max-w-full flex gap-3.5 overflow-x-auto snap-x pb-2 sm:grid sm:grid-cols-2 md:grid-cols-3 sm:overflow-visible">
                  {activePlatformOffers.map((offer, idx) => {
                    const imgSrc =
                      offer.imageUrl || OFFER_FALLBACK_IMAGES[idx % OFFER_FALLBACK_IMAGES.length];
                    const badgeLabel =
                      offer.discountType === 'percent'
                        ? `${offer.discountValue}%`
                        : `₹${offer.discountValue} OFF`;
                    const isSelected = selectedPromoCode === offer.code;
                    return (
                      <button
                        key={offer.id}
                        type="button"
                        onClick={() => handleSelectPromo(offer.code)}
                        className={`w-[165px] shrink-0 sm:w-auto sm:shrink snap-start h-44 sm:h-48 rounded-2xl relative overflow-hidden group text-left shadow-sm hover:shadow-md transition-all cursor-pointer ${
                          isSelected ? 'ring-2 ring-[var(--tc-primary)] ring-offset-2 ring-offset-[#FAF6F0]' : ''
                        }`}
                      >
                        <img
                          src={imgSrc}
                          alt={offer.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div
                          className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/15"
                          aria-hidden="true"
                        />
                        {/* Top-left bright orange discount tag */}
                        <span className="absolute top-0 left-0 px-3 py-1.5 rounded-br-2xl bg-[var(--tc-primary)] text-white font-display font-bold text-sm sm:text-base shadow-md tabular-nums">
                          {badgeLabel}
                        </span>
                        {/* Bottom floating white promo code pill */}
                        <div className="absolute bottom-2.5 inset-x-2.5 bg-white/95 backdrop-blur-xs rounded-xl py-1.5 px-2.5 text-center shadow-sm">
                          <p className="text-[11px] text-stone-600 truncate">
                            Use Code:{' '}
                            <span className="font-mono font-bold text-stone-950">
                              {offer.code}
                            </span>
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Our Restaurants */}
            <div id="storefronts" className="lg:col-span-6 min-w-0 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950">
                  Our Restaurants
                </h2>
                <Link
                  to="/restaurants"
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[var(--tc-primary)] hover:text-[var(--tc-secondary)] whitespace-nowrap shrink-0"
                >
                  <span>View All</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {searchOpen && (
                <div className="relative">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter restaurants by name or cuisine..."
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className="absolute right-2.5 top-2.5 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-48 rounded-2xl border border-stone-200 bg-white animate-pulse"
                    />
                  ))}
                </div>
              ) : (
                <div className="w-full max-w-full flex gap-3.5 overflow-x-auto snap-x pb-2 sm:grid sm:grid-cols-2 md:grid-cols-3 sm:overflow-visible">
                  {filteredVendors.map((v) => {
                    const promoQuery = selectedPromoCode
                      ? `&promo=${encodeURIComponent(selectedPromoCode)}`
                      : '';
                    const targetUrl = `/r/${v.slug}?table=T1&mode=${selectedMode}${promoQuery}`;
                    return (
                      <article
                        key={v.id}
                        className="w-[175px] shrink-0 sm:w-auto sm:shrink min-w-0 snap-start rounded-2xl bg-white border border-stone-200/80 p-2.5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                      >
                        <div>
                          <div className="aspect-[16/11] rounded-xl overflow-hidden bg-stone-100 relative">
                            <img
                              src={v.settings.heroBannerUrl}
                              alt={`${v.settings.restaurantName} — ${v.settings.cuisineType}`}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                          <div className="pt-2.5 pb-2 px-1 text-center">
                            <h3 className="font-display text-sm font-bold text-stone-950 truncate">
                              {v.settings.restaurantName}
                            </h3>
                            <p className="text-[11px] text-stone-500 truncate mt-0.5">
                              {v.settings.cuisineType}
                            </p>
                          </div>
                        </div>

                        <Link
                          to={targetUrl}
                          className="w-full py-2 rounded-full bg-[var(--tc-primary)] hover:bg-[var(--tc-secondary)] text-white text-xs font-bold text-center transition-colors shadow-xs whitespace-nowrap"
                        >
                          Order Now
                        </Link>
                      </article>
                    );
                  })}
                  {filteredVendors.length === 0 && (
                    <div className="col-span-full p-6 rounded-2xl bg-white border border-stone-200 text-center text-xs text-stone-500">
                      No restaurants match &ldquo;{searchQuery}&rdquo;.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 4-Step Numbered Platform Features Bar */}
          <section
            id="features"
            className="rounded-3xl bg-white border border-stone-200/80 p-5 sm:p-7 shadow-xs"
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
              {platformSteps.map((step) => (
                <div
                  key={step.num}
                  className="flex flex-col items-center text-center space-y-2.5 px-2"
                >
                  <div className="relative">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center">
                      <step.icon className="w-5 h-5" />
                    </div>
                    <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--tc-primary)] text-white font-mono text-[11px] font-bold flex items-center justify-center shadow-xs">
                      {step.num}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-stone-950">
                      {step.title}
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5 leading-snug">{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </section>

        {/* SaaS Pricing — fully controlled by Super Admin settings (Modes A/B/C) */}
        <PricingSection />
      </main>

      <PublicWebsiteFooter />
      <PublicMobileBottomNav />

      {popupCfg && (
        <OfferPopupModal
          open={offerPopupOpen}
          popup={popupCfg}
          currencySymbol="₹"
          primaryColor={platform.primaryColor || '#F97316'}
          secondaryColor={platform.secondaryColor || '#EA580C'}
          onClose={() => setOfferPopupOpen(false)}
          onClaim={(code) => handleSelectPromo(code)}
        />
      )}
    </div>
  );
}
