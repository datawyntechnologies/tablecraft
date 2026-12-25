import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Flame, Sparkles, Tag } from 'lucide-react';
import { OfferPopupModal } from '../components/OfferPopupModal';
import {
  PublicMobileBottomNav,
  PublicWebsiteFooter,
  PublicWebsiteNavbar,
} from '../components/PublicWebsiteShell';
import { SeoHead } from '../components/SeoHead';
import { usePlatform } from '../context/PlatformContext';

const OFFER_FALLBACK_IMAGES = [
  '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
  '/src/assets/images/dish_smash_burger_1796549761486.jpg',
  '/src/assets/images/dish_truffle_pasta_1796549761106.jpg',
  '/src/assets/images/dish_matcha_latte_1796549760961.jpg',
];

export default function OffersPage() {
  const { platform, vendors } = usePlatform();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);

  const activePlatformOffers = (platform.specialOffers || []).filter((o) => o.active);
  const popupCfg = platform.offerPopup;

  const vendorOfferCards = vendors.flatMap((v) =>
    (v.settings.specialOffers || [])
      .filter((o) => o.active)
      .map((offer) => ({
        vendor: v,
        offer,
      }))
  );

  const copyCode = (code: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2200);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#FAF6F0] text-stone-900 flex flex-col">
      <SeoHead
        seo={platform.seo}
        siteName={platform.companyName}
        defaultTitle={`Special Offers & Deals — ${platform.companyName}`}
        defaultDescription={`Unlock exclusive food deals, promo codes, and dining offers across restaurants on ${platform.companyName}.`}
      />

      <PublicWebsiteNavbar />

      <main className="flex-1 w-full min-w-0 pb-20 md:pb-12">
        {/* Header Hero */}
        <section className="relative bg-[#121110] text-white overflow-hidden w-full">
          <img
            src="/src/assets/images/hero_bistro_banner_1796549760024.jpg"
            alt="Special dining offers"
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#121110]/95 via-[#121110]/80 to-[#121110]/45"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-11 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[11px] font-bold uppercase tracking-wider">
                <Flame className="w-3 h-3" />
                Hot Deals &amp; Promo Codes
              </span>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
                Featured Offers &amp; Discounts
              </h1>
              <p className="text-xs sm:text-sm text-stone-300">
                Tap any promo code below to copy or apply it directly to your Dine-In, Takeaway, or Delivery order.
              </p>
            </div>

            {popupCfg?.enabled && (
              <button
                type="button"
                onClick={() => setPopupOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] hover:brightness-105 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-lg shadow-orange-500/25 shrink-0"
              >
                <Sparkles className="w-4 h-4" />
                <span>Open Special Offer Card</span>
              </button>
            )}
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-10">
          {/* Platform-Wide Featured Offers */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 flex items-center gap-2">
                <Flame className="w-5 h-5 text-[var(--tc-primary)] fill-[var(--tc-primary)]" />
                <span>Platform-Wide Offers</span>
              </h2>
              <Link
                to="/restaurants"
                className="text-xs sm:text-sm font-bold text-[var(--tc-primary)] hover:text-[var(--tc-secondary)] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Browse Restaurants</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {activePlatformOffers.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white border border-stone-200 text-xs text-stone-500">
                No platform-wide special offers are active right now.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {activePlatformOffers.map((offer, idx) => {
                  const imgSrc =
                    offer.imageUrl || OFFER_FALLBACK_IMAGES[idx % OFFER_FALLBACK_IMAGES.length];
                  const badgeLabel =
                    offer.discountType === 'percent'
                      ? `${offer.discountValue}% OFF`
                      : `₹${offer.discountValue} OFF`;
                  const isCopied = copiedCode === offer.code;
                  return (
                    <article
                      key={offer.id}
                      className="min-w-0 rounded-2xl bg-white border border-stone-200/80 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div>
                        <div className="relative h-44 bg-stone-100">
                          <img
                            src={imgSrc}
                            alt={offer.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/15" />
                          <span className="absolute top-0 left-0 px-3.5 py-1.5 rounded-br-2xl bg-[var(--tc-primary)] text-white font-display font-bold text-sm shadow-md tabular-nums">
                            {badgeLabel}
                          </span>
                        </div>

                        <div className="p-4 space-y-2">
                          <h3 className="font-display text-base font-bold text-stone-950">
                            {offer.title}
                          </h3>
                          <p className="text-xs text-stone-600 leading-relaxed">
                            {offer.subtitle}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-dashed border-stone-300 font-mono text-xs font-bold text-stone-900">
                              {offer.code}
                            </span>
                            {offer.minOrder > 0 && (
                              <span className="text-[11px] font-mono text-stone-500">
                                Min ₹{offer.minOrder}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-4 pb-4 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyCode(offer.code)}
                          className="min-h-[40px] px-3.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-xs font-semibold text-stone-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <Link
                          to={`/restaurants?promo=${encodeURIComponent(offer.code)}`}
                          className="flex-1 min-h-[40px] rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] hover:brightness-105 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs"
                        >
                          <span>Order with Offer</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Restaurant-Specific Deals */}
          {vendorOfferCards.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 flex items-center gap-2">
                <Tag className="w-5 h-5 text-[var(--tc-primary)]" />
                <span>Restaurant Specials</span>
              </h2>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {vendorOfferCards.map(({ vendor, offer }) => {
                  const cur = vendor.settings.currencySymbol || '₹';
                  const badge =
                    offer.discountType === 'percent'
                      ? `${offer.discountValue}% OFF`
                      : `${cur}${offer.discountValue} OFF`;

                  return (
                    <article
                      key={`${vendor.id}-${offer.id}`}
                      className="min-w-0 rounded-2xl bg-white border border-stone-200/80 p-4 shadow-xs flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-stone-600 truncate">
                            {vendor.settings.restaurantName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[var(--tc-primary-soft)] text-[var(--tc-secondary)] font-mono text-[11px] font-bold shrink-0">
                            {badge}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-stone-950">
                          {offer.title}
                        </h3>
                        <p className="text-xs text-stone-600">{offer.subtitle}</p>
                        <p className="text-[11px] font-mono text-stone-500">
                          Code: <strong className="text-stone-900">{offer.code}</strong>
                          {offer.minOrder > 0 ? ` · Min ${cur}${offer.minOrder}` : ''}
                        </p>
                      </div>

                      <Link
                        to={`/r/${vendor.slug}?table=T1&promo=${encodeURIComponent(offer.code)}`}
                        className="w-full min-h-[40px] rounded-xl bg-[var(--tc-primary)] hover:bg-[var(--tc-secondary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>Apply at {vendor.settings.restaurantName}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>

      <PublicWebsiteFooter />
      <PublicMobileBottomNav />

      {popupCfg && (
        <OfferPopupModal
          open={popupOpen}
          popup={popupCfg}
          currencySymbol="₹"
          primaryColor={platform.primaryColor || '#F97316'}
          secondaryColor={platform.secondaryColor || '#EA580C'}
          onClose={() => setPopupOpen(false)}
          onClaim={(code) => {
            if (code) copyCode(code);
          }}
        />
      )}
    </div>
  );
}
