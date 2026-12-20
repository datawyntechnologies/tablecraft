import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Save } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { OfferSettingsEditor } from '../components/OfferSettingsEditor';
import { OfferRedemptionPanel } from '../components/OfferRedemptionPanel';
import type { OfferPopupConfig, PlatformSettings, SpecialOffer } from '../shared/types';

export default function AdminOffersPage() {
  const { apiFetch } = useAuth();
  const { platform, setPlatform } = usePlatform();

  const [specialOffers, setSpecialOffers] = useState<SpecialOffer[]>([]);
  const [offerPopup, setOfferPopup] = useState<OfferPopupConfig>({
    enabled: true,
    kicker: 'Featured Partner Offer',
    title: 'Save up to 20% on Direct Restaurant Orders',
    description: 'Browse live partner menus and apply offer codes directly at checkout.',
    code: 'DIRECT20',
    discountType: 'percent',
    discountValue: 20,
    minOrder: 499,
    ctaLabel: 'Explore Live Menus',
    imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
    delaySeconds: 12,
  });
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (platform.specialOffers) {
      setSpecialOffers(platform.specialOffers);
    }
    if (platform.offerPopup) {
      setOfferPopup(platform.offerPopup);
    }
  }, [platform]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    setError('');
    try {
      const data = await apiFetch<{ platformSettings: PlatformSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          specialOffers,
          offerPopup,
        }),
      });
      setPlatform(data.platformSettings);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout title="Offers & Promotional Popup">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950">
              Platform Offers &amp; Promotional Offer Popup Card
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Configure homepage deal cards, generate promo codes, and manage the main promotional popup card.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/offers"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              View Public Offers Page
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {savedBanner ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : savedBanner ? 'Saved!' : 'Save Platform Offers'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <OfferSettingsEditor
          offers={specialOffers}
          popup={offerPopup}
          currencySymbol="₹"
          primaryColor={platform.primaryColor || '#0F172A'}
          scopeLabel="the main platform homepage (/) & offers page"
          onChangeOffers={setSpecialOffers}
          onChangePopup={setOfferPopup}
        />
      </form>

      <div className="mt-6">
        <OfferRedemptionPanel
          statsUrl="/api/admin/offers/stats"
          redemptionsUrl="/api/admin/offers/redemptions"
          currencySymbol="₹"
          showVendor
        />
      </div>
    </AdminLayout>
  );
}
