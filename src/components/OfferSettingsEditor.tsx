import React, { useState } from 'react';
import {
  Eye,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { OfferPopupConfig, SpecialOffer } from '../shared/types';
import { OfferPopupModal } from './OfferPopupModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

const POPUP_IMAGE_PRESETS = [
  { label: 'Wood-Fired Trattoria Pizza', url: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg' },
  { label: 'Black Truffle Pasta', url: '/src/assets/images/dish_truffle_pasta_1796549761106.jpg' },
  { label: 'Double Smash Burger', url: '/src/assets/images/dish_smash_burger_1796549761486.jpg' },
  { label: 'Iced Ceremonial Matcha', url: '/src/assets/images/dish_matcha_latte_1796549760961.jpg' },
  { label: 'Bistro Dining Room', url: '/src/assets/images/hero_bistro_banner_1796549760024.jpg' },
];

function generatePromoCode(discountType: 'percent' | 'flat', discountValue: number): string {
  const prefixes =
    discountType === 'flat' ? ['FLAT', 'CASH', 'DROP', 'DEAL'] : ['SAVE', 'DINE', 'FEAST', 'BITE'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const val = Math.max(5, Math.round(discountValue || 15));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const suffix =
    chars[Math.floor(Math.random() * chars.length)] +
    chars[Math.floor(Math.random() * chars.length)];
  return `${prefix}${val}${suffix}`;
}

async function readAndOptimizeImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, SVG).');
  }
  if (file.size > 5_000_000) {
    throw new Error('Image file must be under 5 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read selected image.'));
    };
    reader.onerror = () => reject(new Error('Failed to load image file.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' || file.size < 350_000) {
    return rawDataUrl;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL('image/jpeg', 0.84);
      resolve(out.length < rawDataUrl.length ? out : rawDataUrl);
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

interface UsageLimitValues {
  perCustomerLimit?: number;
  totalLimit?: number;
  maxClaims?: number;
  startsAt?: string;
  expiresAt?: string;
}

function isoToLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

const PER_CUSTOMER_PRESETS = [1, 2, 3, 5];

/**
 * "Customer Usage Limits" panel shared by special offers and the promo popup.
 * perCustomerLimit/totalLimit are optional — undefined means unlimited.
 */
function UsageLimitFields({
  value,
  onChange,
}: {
  value: UsageLimitValues;
  onChange: (next: UsageLimitValues) => void;
}) {
  const perCustomerMode =
    value.perCustomerLimit === undefined
      ? 'unlimited'
      : PER_CUSTOMER_PRESETS.includes(value.perCustomerLimit)
        ? String(value.perCustomerLimit)
        : 'custom';
  const totalMode = value.totalLimit === undefined ? 'unlimited' : 'custom';
  const claimsMode = value.maxClaims === undefined ? 'unlimited' : 'custom';

  const setPerCustomer = (mode: string) => {
    if (mode === 'unlimited') {
      // Explicit undefined clears the limit — omitting the key would leave the
      // previous value in place after the parent's object spread.
      onChange({ ...value, perCustomerLimit: undefined });
    } else if (mode === 'custom') {
      onChange({ ...value, perCustomerLimit: value.perCustomerLimit ?? 10 });
    } else {
      onChange({ ...value, perCustomerLimit: Number(mode) });
    }
  };

  const setTotal = (mode: string) => {
    if (mode === 'unlimited') {
      onChange({ ...value, totalLimit: undefined });
    } else {
      onChange({ ...value, totalLimit: value.totalLimit ?? 100 });
    }
  };

  const setClaims = (mode: string) => {
    if (mode === 'unlimited') {
      onChange({ ...value, maxClaims: undefined });
    } else {
      onChange({ ...value, maxClaims: value.maxClaims ?? 500 });
    }
  };

  const inputCls =
    'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono';
  const labelCls = 'block text-[11px] font-medium text-slate-600 mb-1';

  return (
    <div className="rounded-xl border border-slate-200 bg-white/70 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800">Customer Usage Limits</p>
        <p className="text-[10px] text-slate-400">Optional — enforced at checkout</p>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <div>
          <label className={labelCls}>Max redemptions per customer</label>
          <select
            value={perCustomerMode}
            onChange={(e) => setPerCustomer(e.target.value)}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
          >
            <option value="unlimited">Unlimited</option>
            <option value="1">1 time</option>
            <option value="2">2 times</option>
            <option value="3">3 times</option>
            <option value="5">5 times</option>
            <option value="custom">Custom limit</option>
          </select>
          <p className="text-[10px] text-slate-400 mt-1">Same verified phone/email counts as one customer.</p>
        </div>

        {perCustomerMode === 'custom' && (
          <div>
            <label className={labelCls}>Custom per-customer limit</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={value.perCustomerLimit ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  perCustomerLimit: Math.max(1, Math.min(1000, Math.floor(Number(e.target.value) || 1))),
                })
              }
              className={inputCls}
            />
          </div>
        )}

        <div>
          <label className={labelCls}>Total redemption limit</label>
          <select
            value={totalMode}
            onChange={(e) => setTotal(e.target.value)}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
          >
            <option value="unlimited">Unlimited</option>
            <option value="custom">Custom total limit</option>
          </select>
        </div>

        {totalMode === 'custom' && (
          <div>
            <label className={labelCls}>Total redemptions allowed</label>
            <input
              type="number"
              min={1}
              max={1000000}
              value={value.totalLimit ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  totalLimit: Math.max(1, Math.min(1000000, Math.floor(Number(e.target.value) || 1))),
                })
              }
              className={inputCls}
            />
          </div>
        )}

        <div>
          <label className={labelCls}>Maximum claims</label>
          <select
            value={claimsMode}
            onChange={(e) => setClaims(e.target.value)}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
          >
            <option value="unlimited">Unlimited</option>
            <option value="custom">Custom claim limit</option>
          </select>
          <p className="text-[10px] text-slate-400 mt-1">How many customers can save/copy this offer.</p>
        </div>

        {claimsMode === 'custom' && (
          <div>
            <label className={labelCls}>Claims allowed</label>
            <input
              type="number"
              min={1}
              max={1000000}
              value={value.maxClaims ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  maxClaims: Math.max(1, Math.min(1000000, Math.floor(Number(e.target.value) || 1))),
                })
              }
              className={inputCls}
            />
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Offer start date (optional)</label>
          <input
            type="datetime-local"
            value={isoToLocalInput(value.startsAt)}
            onChange={(e) => onChange({ ...value, startsAt: localInputToIso(e.target.value) })}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Offer expiry date (optional)</label>
          <input
            type="datetime-local"
            value={isoToLocalInput(value.expiresAt)}
            onChange={(e) => onChange({ ...value, expiresAt: localInputToIso(e.target.value) })}
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}

interface OfferSettingsEditorProps {
  offers: SpecialOffer[];
  popup: OfferPopupConfig;
  currencySymbol?: string;
  primaryColor?: string;
  scopeLabel?: string;
  onChangeOffers: (next: SpecialOffer[]) => void;
  onChangePopup: (next: OfferPopupConfig) => void;
}

export function OfferSettingsEditor({
  offers,
  popup,
  currencySymbol = '₹',
  primaryColor = '#0F172A',
  scopeLabel = 'your customer website',
  onChangeOffers,
  onChangePopup,
}: OfferSettingsEditorProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'offers' | 'popup'>('all');
  const [deleteOfferTarget, setDeleteOfferTarget] = useState<SpecialOffer | null>(null);

  const addOffer = () => {
    const idx = offers.length + 1;
    const next: SpecialOffer = {
      id: `off-${Date.now().toString(36)}-${idx}`,
      title: 'Flat 15% Off',
      subtitle: 'Valid on Dine-In, Takeaway & Delivery orders',
      code: generatePromoCode('percent', 15),
      discountType: 'percent',
      discountValue: 15,
      minOrder: 399,
      accentColor: primaryColor || '#0F766E',
      imageUrl: '',
      active: true,
    };
    onChangeOffers([...offers, next]);
  };

  const updateOffer = (id: string, patch: Partial<SpecialOffer>) => {
    onChangeOffers(offers.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  };

  const confirmDeleteOffer = () => {
    if (!deleteOfferTarget) return;
    onChangeOffers(offers.filter((o) => o.id !== deleteOfferTarget.id));
    setDeleteOfferTarget(null);
  };

  const handlePopupImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    try {
      const dataUrl = await readAndOptimizeImage(file);
      onChangePopup({ ...popup, imageUrl: dataUrl });
    } catch (err) {
      setUploadError((err as Error).message);
    }
  };

  const handleOfferImageUpload = async (
    offerId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    try {
      const dataUrl = await readAndOptimizeImage(file);
      updateOffer(offerId, { imageUrl: dataUrl });
    } catch (err) {
      setUploadError((err as Error).message);
    }
  };

  const showOffersSection = activeTab === 'all' || activeTab === 'offers';
  const showPopupSection = activeTab === 'all' || activeTab === 'popup';

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs Separating Special Offers & Promotional Offer Popup Card */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-slate-200/75 rounded-lg border border-slate-200">
          {(
            [
              { id: 'all', label: 'All Offer Cards' },
              { id: 'offers', label: `Special Offers (${offers.length})` },
              { id: 'popup', label: 'Promotional Offer Popup Card' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-500">
          Live on {scopeLabel}
        </p>
      </div>

      {uploadError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="p-1 hover:bg-red-100 rounded cursor-pointer"
            aria-label="Dismiss image upload error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Card 1: Special Offers & Offer Popup Card (Deals Strip) */}
      {showOffersSection && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                <Tag className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-slate-950">
                  Special Offers &amp; Offer Popup Card
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add promo deal cards ({offers.filter((o) => o.active).length} active) and enter custom codes or generate promo codes automatically.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={addOffer}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-900 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Special Offer
            </button>
          </div>

          {offers.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              No special offers added yet. Click &ldquo;Add Special Offer&rdquo; to publish deals for your guests.
            </div>
          ) : (
            <div className="space-y-4">
              {offers.map((offer, idx) => (
                <div
                  key={offer.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-500">
                      Special Offer #{idx + 1}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={offer.active}
                          onChange={(e) => updateOffer(offer.id, { active: e.target.checked })}
                          className="w-4 h-4 accent-slate-900"
                        />
                        Active
                      </label>
                      <button
                        type="button"
                        onClick={() => setDeleteOfferTarget(offer)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        aria-label={`Remove offer ${offer.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Offer Headline
                      </label>
                      <input
                        type="text"
                        value={offer.title}
                        onChange={(e) => updateOffer(offer.id, { title: e.target.value })}
                        placeholder="Flat 20% Off"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Promo Code
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={offer.code}
                          onChange={(e) =>
                            updateOffer(offer.id, { code: e.target.value.toUpperCase() })
                          }
                          placeholder="SAVE20"
                          className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono uppercase"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateOffer(offer.id, {
                              code: generatePromoCode(offer.discountType, offer.discountValue),
                            })
                          }
                          title="Generate random promo code"
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-800 cursor-pointer shrink-0"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          Gen
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Accent Color
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={offer.accentColor || '#14532D'}
                          onChange={(e) => updateOffer(offer.id, { accentColor: e.target.value })}
                          className="w-9 h-9 rounded border border-slate-300 p-0.5 cursor-pointer bg-white"
                        />
                        <input
                          type="text"
                          value={offer.accentColor || '#14532D'}
                          onChange={(e) => updateOffer(offer.id, { accentColor: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Subtitle / Conditions
                      </label>
                      <input
                        type="text"
                        value={offer.subtitle}
                        onChange={(e) => updateOffer(offer.id, { subtitle: e.target.value })}
                        placeholder="Valid on orders above ₹599"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Discount Type &amp; Value
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          value={offer.discountType}
                          onChange={(e) =>
                            updateOffer(offer.id, {
                              discountType: e.target.value === 'flat' ? 'flat' : 'percent',
                            })
                          }
                          className="px-2 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                        >
                          <option value="percent">%</option>
                          <option value="flat">{currencySymbol}</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          value={offer.discountValue}
                          onChange={(e) =>
                            updateOffer(offer.id, {
                              discountValue: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Min Order ({currencySymbol})
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={offer.minOrder}
                        onChange={(e) =>
                          updateOffer(offer.id, {
                            minOrder: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Max Discount ({currencySymbol}, optional)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={offer.maxDiscount ?? ''}
                        onChange={(e) => {
                          const v = Math.floor(Number(e.target.value) || 0);
                          updateOffer(offer.id, { maxDiscount: v > 0 ? v : undefined });
                        }}
                        placeholder="No cap"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>

                    {/* Optional Offer Card Image URL or Upload */}
                    <div className="sm:col-span-4 pt-1">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Offer Card Image (Optional — Paste URL or Upload)
                      </label>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        {offer.imageUrl && (
                          <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0">
                            <img
                              src={offer.imageUrl}
                              alt={offer.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <input
                          type="text"
                          value={offer.imageUrl || ''}
                          onChange={(e) => updateOffer(offer.id, { imageUrl: e.target.value })}
                          placeholder="https://... or upload offer thumbnail"
                          className="flex-1 min-w-0 w-full sm:w-auto px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                        />
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 cursor-pointer shrink-0 whitespace-nowrap">
                          <Upload className="w-3.5 h-3.5" />
                          Upload
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleOfferImageUpload(offer.id, e)}
                            className="hidden"
                          />
                        </label>
                        {offer.imageUrl && (
                          <button
                            type="button"
                            onClick={() => updateOffer(offer.id, { imageUrl: '' })}
                            className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-red-50 text-xs text-slate-600 hover:text-red-600 cursor-pointer shrink-0"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <UsageLimitFields
                    value={offer}
                    onChange={(next) => updateOffer(offer.id, next)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Card 2: Promotional Offer Popup Card */}
      {showPopupSection && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-display text-base font-bold text-slate-950">
                  Promotional Offer Popup Card
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Appears after {popup.delaySeconds}s of browsing or when guests tap &ldquo;View Offer&rdquo; on {scopeLabel}.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                Preview Popup
              </button>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={popup.enabled}
                  onChange={(e) => onChangePopup({ ...popup, enabled: e.target.checked })}
                  className="w-4 h-4 accent-slate-900"
                />
                Popup Enabled
              </label>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kicker / Eyebrow</label>
              <input
                type="text"
                value={popup.kicker}
                onChange={(e) => onChangePopup({ ...popup, kicker: e.target.value })}
                placeholder="Chef's Special Deal"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Popup Title</label>
              <input
                type="text"
                value={popup.title}
                onChange={(e) => onChangePopup({ ...popup, title: e.target.value })}
                placeholder="Flat 20% Off your order"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Popup Description</label>
              <textarea
                rows={2}
                value={popup.description}
                onChange={(e) => onChangePopup({ ...popup, description: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Promo Code (Add Custom or Generate)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={popup.code}
                  onChange={(e) => onChangePopup({ ...popup, code: e.target.value.toUpperCase() })}
                  placeholder="WELCOME20"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChangePopup({
                      ...popup,
                      code: generatePromoCode(popup.discountType, popup.discountValue),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Generate Code
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">CTA Button Label</label>
              <input
                type="text"
                value={popup.ctaLabel}
                onChange={(e) => onChangePopup({ ...popup, ctaLabel: e.target.value })}
                placeholder="Claim 20% Off"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={popup.discountType}
                  onChange={(e) =>
                    onChangePopup({
                      ...popup,
                      discountType: e.target.value === 'flat' ? 'flat' : 'percent',
                    })
                  }
                  className="w-full px-2 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="percent">% Off</option>
                  <option value="flat">Flat {currencySymbol}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Value</label>
                <input
                  type="number"
                  min={0}
                  value={popup.discountValue}
                  onChange={(e) =>
                    onChangePopup({ ...popup, discountValue: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Min ({currencySymbol})</label>
                <input
                  type="number"
                  min={0}
                  value={popup.minOrder}
                  onChange={(e) =>
                    onChangePopup({ ...popup, minOrder: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Max Discount Cap ({currencySymbol}, optional)
              </label>
              <input
                type="number"
                min={0}
                value={popup.maxDiscount ?? ''}
                onChange={(e) => {
                  const v = Math.floor(Number(e.target.value) || 0);
                  onChangePopup({
                    ...popup,
                    maxDiscount: v > 0 ? v : undefined,
                  });
                }}
                placeholder="No cap"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Caps the discount amount (e.g. 20% off up to {currencySymbol}100).
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Popup Delay (seconds, min 10s recommended)
              </label>
              <input
                type="number"
                min={3}
                max={60}
                value={popup.delaySeconds}
                onChange={(e) =>
                  onChangePopup({
                    ...popup,
                    delaySeconds: Math.max(3, Math.min(60, Number(e.target.value) || 10)),
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            {/* Offer Popup Banner Image: URL, File Upload, Preset Picker & Live Thumbnail */}
            <div className="sm:col-span-2 p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-slate-600" />
                  Offer Popup Image (URL, Upload, or Preset)
                </label>
                {popup.imageUrl && (
                  <button
                    type="button"
                    onClick={() => onChangePopup({ ...popup, imageUrl: '' })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline cursor-pointer w-fit"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear Image
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="w-full sm:w-36 h-24 rounded-xl border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                  {popup.imageUrl ? (
                    <img
                      src={popup.imageUrl}
                      alt={popup.title || 'Offer popup banner'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-2 text-[11px] text-slate-400 space-y-1">
                      <ImageIcon className="w-5 h-5 mx-auto text-slate-300" />
                      <p>No image</p>
                    </div>
                  )}
                </div>

                <div className="flex-1 w-full space-y-2.5">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={popup.imageUrl}
                      onChange={(e) => onChangePopup({ ...popup, imageUrl: e.target.value })}
                      placeholder="Paste image URL (https://...) or click Upload"
                      className="flex-1 min-w-0 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                    />
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Image
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePopupImageUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div>
                    <select
                      aria-label="Choose a preset offer popup image"
                      value={
                        POPUP_IMAGE_PRESETS.some((p) => p.url === popup.imageUrl)
                          ? popup.imageUrl
                          : 'custom'
                      }
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          onChangePopup({ ...popup, imageUrl: e.target.value });
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                    >
                      <option value="custom">Choose from restaurant photo presets (optional)...</option>
                      {POPUP_IMAGE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          Preset: {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <UsageLimitFields value={popup} onChange={(next) => onChangePopup({ ...popup, ...next })} />
            </div>
          </div>
        </section>
      )}

      <OfferPopupModal
        open={previewOpen}
        popup={popup}
        currencySymbol={currencySymbol}
        primaryColor={primaryColor}
        onClose={() => setPreviewOpen(false)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteOfferTarget)}
        title="Delete Special Offer"
        itemName={
          deleteOfferTarget
            ? `${deleteOfferTarget.title} (${deleteOfferTarget.code || 'No Code'})`
            : undefined
        }
        description="This promotional deal card will be removed once you save your offer changes."
        confirmLabel="Remove Offer"
        onCancel={() => setDeleteOfferTarget(null)}
        onConfirm={confirmDeleteOffer}
      />
    </div>
  );
}
