import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  Check,
  Clock,
  CreditCard,
  MapPin,
  QrCode,
  Search,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import type { OrderType } from '../shared/types';
import {
  PublicMobileBottomNav,
  PublicWebsiteFooter,
  PublicWebsiteNavbar,
} from '../components/PublicWebsiteShell';
import { SeoHead } from '../components/SeoHead';
import { usePlatform } from '../context/PlatformContext';

export default function RestaurantsPage() {
  const { platform, vendors, vendorsLoading: loading } = usePlatform();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialMode = (searchParams.get('mode') as OrderType) || 'dine_in';
  const initialPromo = searchParams.get('promo') || '';
  const initialQuery = searchParams.get('q') || '';
  const shouldFocusSearch = searchParams.get('search') === '1';

  const [selectedMode, setSelectedMode] = useState<OrderType>(
    ['dine_in', 'takeaway', 'delivery'].includes(initialMode) ? initialMode : 'dine_in'
  );
  const [selectedPromoCode, setSelectedPromoCode] = useState(initialPromo);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [cuisineFilter, setCuisineFilter] = useState('All');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  const focusSearch = () => {
    const el =
      typeof window !== 'undefined' && window.innerWidth < 768
        ? mobileSearchInputRef.current
        : searchInputRef.current;
    el?.focus();
  };

  useEffect(() => {
    if (shouldFocusSearch) {
      setTimeout(focusSearch, 120);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFocusSearch]);

  const cuisines = useMemo(() => {
    const unique = Array.from(
      new Set(
        vendors
          .map((v) => v.settings.cuisineType?.split('·')[0]?.trim())
          .filter((c): c is string => Boolean(c))
      )
    );
    return ['All', ...unique];
  }, [vendors]);

  const filteredVendors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vendors.filter((v) => {
      const ot = v.settings.orderTypes;
      const supportsMode =
        selectedMode === 'dine_in'
          ? ot?.dineIn !== false
          : selectedMode === 'takeaway'
            ? ot?.takeaway !== false
            : ot?.delivery !== false;

      if (!supportsMode) return false;

      if (cuisineFilter !== 'All') {
        const matchesCuisine = v.settings.cuisineType
          .toLowerCase()
          .includes(cuisineFilter.toLowerCase());
        if (!matchesCuisine) return false;
      }

      if (!q) return true;
      return (
        v.settings.restaurantName.toLowerCase().includes(q) ||
        v.settings.cuisineType.toLowerCase().includes(q) ||
        v.settings.tagline.toLowerCase().includes(q) ||
        v.settings.address.toLowerCase().includes(q)
      );
    });
  }, [vendors, selectedMode, cuisineFilter, searchQuery]);

  const clearPromo = () => {
    setSelectedPromoCode('');
    const next = new URLSearchParams(searchParams);
    next.delete('promo');
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#FAF6F0] text-stone-900 flex flex-col">
      <SeoHead
        seo={platform.seo}
        siteName={platform.companyName}
        defaultTitle={`Restaurants — ${platform.companyName}`}
        defaultDescription={`Browse restaurants on ${platform.companyName} for Dine-In QR ordering, Takeaway pickup, and Delivery.`}
      />

      <PublicWebsiteNavbar onSearchClick={focusSearch} />

      <main className="flex-1 w-full min-w-0 pb-20 md:pb-12">
        {/* Compact Dark Atmospheric Header */}
        <section className="relative bg-[#121110] text-white overflow-hidden w-full">
          <img
            src="/src/assets/images/hero_bistro_banner_1796549760024.jpg"
            alt="Restaurants directory backdrop"
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#121110]/95 via-[#121110]/80 to-[#121110]/55"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-4">
            <div className="max-w-2xl space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[11px] font-bold uppercase tracking-wider">
                Live Digital Menus
              </span>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
                Explore Our Restaurants
              </h1>
              <p className="text-xs sm:text-sm text-stone-300">
                Choose Dine-In QR table ordering, Takeaway pickup, or Doorstep Delivery with Cash, Card &amp; UPI.
              </p>
            </div>

            {/* Mode Switcher + Search Row */}
            <div className="flex flex-col md:flex-row md:items-center gap-3 pt-1">
              <div className="inline-grid grid-cols-3 gap-2 w-full md:w-auto">
                {[
                  { key: 'dine_in' as const, label: 'Dine-In', icon: QrCode },
                  { key: 'takeaway' as const, label: 'Takeaway', icon: ShoppingBag },
                  { key: 'delivery' as const, label: 'Delivery', icon: Bike },
                ].map((m) => {
                  const active = selectedMode === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setSelectedMode(m.key)}
                      className={`min-h-[42px] min-w-0 px-3 sm:px-4 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                        active
                          ? 'bg-[var(--tc-primary)] border-[var(--tc-primary)] text-white shadow-sm'
                          : 'bg-white/10 border-white/15 text-stone-200 hover:bg-white/15'
                      }`}
                    >
                      <m.icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search restaurants, cuisines, or dishes..."
                  className="w-full h-[42px] pl-10 pr-9 rounded-xl bg-white text-stone-900 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-2.5 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          {selectedPromoCode && (
            <div className="px-4 py-3 rounded-2xl bg-white border border-orange-200 flex items-center justify-between gap-3 text-xs sm:text-sm shadow-xs">
              <div className="flex items-center gap-2 text-stone-800 min-w-0">
                <Check className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                <span className="truncate">
                  Promo code <strong className="font-mono">{selectedPromoCode}</strong> will auto-apply when you open any menu below.
                </span>
              </div>
              <button
                type="button"
                onClick={clearPromo}
                className="text-xs font-semibold text-stone-500 hover:text-stone-900 cursor-pointer shrink-0"
              >
                Clear
              </button>
            </div>
          )}

          {/* Sticky search + cuisine filters on mobile — stays under the
              h-14/h-16 site navbar while the restaurant grid scrolls.
              Desktop keeps the hero search and static chips. */}
          <div className="sticky top-14 sm:top-16 md:static z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 pt-1 pb-2 space-y-2.5 bg-[#FAF6F0]/95 backdrop-blur-md shadow-[0_6px_16px_-8px_rgba(0,0,0,0.15)] md:mx-0 md:px-0 md:bg-transparent md:backdrop-blur-none md:shadow-none md:pt-0 md:pb-0 md:space-y-0">
            <div className="relative md:hidden">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search restaurants, cuisines, or dishes..."
                className="w-full h-[42px] pl-10 pr-9 rounded-xl bg-white border border-stone-200/80 text-stone-900 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)] shadow-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-2.5 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Cuisine Filter Chips */}
            <div className="w-full max-w-full flex items-center gap-2 overflow-x-auto pb-1">
              {cuisines.map((c) => {
                const active = cuisineFilter === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCuisineFilter(c)}
                    className={`px-3.5 py-2 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--tc-primary)] text-white border-[var(--tc-primary)] shadow-xs'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-72 rounded-2xl border border-stone-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredVendors.map((v) => {
                const promoQuery = selectedPromoCode
                  ? `&promo=${encodeURIComponent(selectedPromoCode)}`
                  : '';
                const targetUrl = `/r/${v.slug}?table=T1&mode=${selectedMode}${promoQuery}`;
                const topOffer = (v.settings.specialOffers || []).find((o) => o.active);
                const pm = v.settings.paymentMethods;
                const acceptedPayments = [
                  pm?.cash !== false && 'Cash',
                  pm?.card !== false && 'Card',
                  pm?.upi !== false && 'UPI',
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <article
                    key={v.id}
                    className="min-w-0 rounded-2xl bg-white border border-stone-200/80 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                  >
                    <div>
                      <div className="aspect-[16/10] bg-stone-100 relative overflow-hidden">
                        <img
                          src={v.settings.heroBannerUrl}
                          alt={v.settings.restaurantName}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        {topOffer && (
                          <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--tc-primary)] text-white text-[11px] font-bold shadow-sm">
                            <Tag className="w-3 h-3" />
                            <span>
                              {topOffer.discountType === 'percent'
                                ? `${topOffer.discountValue}% OFF`
                                : `₹${topOffer.discountValue} OFF`}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="p-4 space-y-2">
                        <div>
                          <h2 className="font-display text-lg font-bold text-stone-950 truncate">
                            {v.settings.restaurantName}
                          </h2>
                          <p className="text-xs font-medium text-[var(--tc-primary)] truncate">
                            {v.settings.cuisineType}
                          </p>
                        </div>

                        <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                          {v.settings.tagline}
                        </p>

                        <div className="pt-1 space-y-1 text-[11px] text-stone-500">
                          <p className="flex items-center gap-1.5 truncate">
                            <Clock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span className="truncate">{v.settings.openingHours}</span>
                          </p>
                          <p className="flex items-center gap-1.5 truncate">
                            <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span className="truncate">{v.settings.address}</span>
                          </p>
                          {acceptedPayments && (
                            <p className="flex items-center gap-1.5 truncate">
                              <CreditCard className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span className="truncate">{acceptedPayments}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 pb-4">
                      <Link
                        to={targetUrl}
                        className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] hover:brightness-105 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs"
                      >
                        <span>Order Now</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </article>
                );
              })}

              {filteredVendors.length === 0 && (
                <div className="col-span-full rounded-2xl bg-white border border-stone-200 p-8 text-center space-y-3">
                  <p className="font-display text-base font-bold text-stone-900">
                    No restaurants match your filter
                  </p>
                  <p className="text-xs text-stone-500">
                    Try clearing the search query or switching cuisines.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCuisineFilter('All');
                    }}
                    className="px-4 py-2 rounded-xl bg-[var(--tc-primary)] text-white text-xs font-bold cursor-pointer"
                  >
                    Reset Filters
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      <PublicWebsiteFooter />
      <PublicMobileBottomNav />
    </div>
  );
}
