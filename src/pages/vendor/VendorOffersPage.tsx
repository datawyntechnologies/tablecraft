import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Save } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { OfferSettingsEditor } from '../../components/OfferSettingsEditor';
import { OfferRedemptionPanel } from '../../components/OfferRedemptionPanel';
import type { OfferPopupConfig, SpecialOffer, Vendor } from '../../shared/types';

export default function VendorOffersPage() {
  const { apiFetch, setVendorState, can } = useAuth();
  const { vendor, reload } = useVendorWorkspace();

  const [specialOffers, setSpecialOffers] = useState<SpecialOffer[]>([]);
  const [offerPopup, setOfferPopup] = useState<OfferPopupConfig>({
    enabled: true,
    kicker: "Chef's Special Deal",
    title: 'Flat 20% Off your order',
    description: 'Order directly via QR or takeaway and redeem this promo at checkout.',
    code: 'WELCOME20',
    discountType: 'percent',
    discountValue: 20,
    minOrder: 399,
    ctaLabel: 'Claim 20% Off',
    imageUrl: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg',
    delaySeconds: 12,
  });
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!vendor) return;
    if (vendor.settings.specialOffers) {
      setSpecialOffers(vendor.settings.specialOffers);
    }
    if (vendor.settings.offerPopup) {
      setOfferPopup(vendor.settings.offerPopup);
    }
  }, [vendor]);

  if (!vendor) return null;
  const canEditOffers = can('offers', 'edit');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditOffers) return;
    setSaving(true);
    setSavedBanner(false);
    setError('');
    try {
      const data = await apiFetch<{ vendor: Vendor }>('/api/vendor/offers', {
        method: 'PUT',
        body: JSON.stringify({
          specialOffers,
          offerPopup,
        }),
      });
      setVendorState(data.vendor);
      await reload();
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <VendorLayout moduleKey="offers" title="Offers & Promotional Popup">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950">
              Special Offers &amp; Promotional Offer Popup Card
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Create promotional cards, generate promo codes, and customize your storefront offer popup.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href={`/r/${vendor.slug}?table=T1`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              View Customer Storefront
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            {canEditOffers && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-sm font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
              style={{ backgroundColor: vendor.settings.primaryColor }}
            >
              {savedBanner ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : savedBanner ? 'Saved!' : 'Save Offers & Popup'}
            </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {!canEditOffers && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
            You have view-only access to Offers &amp; Campaigns. Ask your administrator for edit permission.
          </div>
        )}
        <fieldset disabled={!canEditOffers} className="contents">
        <OfferSettingsEditor
          offers={specialOffers}
          popup={offerPopup}
          currencySymbol={vendor.settings.currencySymbol}
          primaryColor={vendor.settings.primaryColor}
          scopeLabel={`your QR & online menu (/r/${vendor.slug})`}
          onChangeOffers={setSpecialOffers}
          onChangePopup={setOfferPopup}
        />
        </fieldset>
      </form>

      {can('offers', 'view') && (
        <div className="mt-6">
          <OfferRedemptionPanel
            statsUrl="/api/vendor/offers/stats"
            redemptionsUrl="/api/vendor/offers/redemptions"
            currencySymbol={vendor.settings.currencySymbol}
          />
        </div>
      )}
    </VendorLayout>
  );
}
