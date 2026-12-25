import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Percent, Plus, Tag, Trash2, X } from 'lucide-react';
import type { OfferPopupConfig } from '../shared/types';
import { optimizedImageUrl } from '../shared/image';

interface OfferPopupModalProps {
  open: boolean;
  popup: OfferPopupConfig;
  currencySymbol?: string;
  primaryColor?: string;
  secondaryColor?: string;
  onClose: () => void;
  onClaim?: (code: string) => void;
}

export function OfferPopupModal({
  open,
  popup,
  currencySymbol = '₹',
  primaryColor = '#F97316',
  secondaryColor = '#EA580C',
  onClose,
  onClaim,
}: OfferPopupModalProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [popup.imageUrl]);

  const badgeText =
    popup.discountType === 'percent'
      ? `Flat ${popup.discountValue}% OFF`
      : `Flat ${currencySymbol}${popup.discountValue} OFF`;

  const popupImageSrc = optimizedImageUrl(popup.imageUrl, 800);
  const hasValidImage = Boolean(popupImageSrc && popup.imageUrl && popup.imageUrl.trim() && !imgError);
  const ctaBg = primaryColor && primaryColor !== '#0F172A' ? primaryColor : '#F97316';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={popup.title}
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            className="relative w-full max-w-[400px] max-h-[88vh] overflow-y-auto overflow-x-hidden bg-white dark:bg-[#1C1917] text-stone-900 dark:text-stone-100 rounded-3xl border border-stone-200/80 dark:border-stone-800 shadow-2xl"
            initial={{ opacity: 0, y: 28, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ type: 'spring', damping: 26, stiffness: 340 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Hero Photo Header with Signature Orange Badge */}
            <div className="relative h-44 sm:h-48 bg-[#141416] overflow-hidden shrink-0">
              {hasValidImage ? (
                <img
                  src={popupImageSrc}
                  alt={popup.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${ctaBg} 0%, #141416 100%)`,
                  }}
                >
                  <Percent className="w-12 h-12 text-white/35" />
                </div>
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-[#141416]/95 via-[#141416]/45 to-black/20 flex flex-col justify-between p-4 sm:p-5 text-white">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--tc-primary)] text-white text-xs font-bold shadow-sm">
                    <Tag className="w-3 h-3" />
                    <span>{popup.kicker || 'Special Offer!'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close offer popup"
                    className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-stone-900 flex items-center justify-center cursor-pointer transition-colors shadow-sm"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-0.5">
                  <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight tabular-nums leading-tight">
                    {badgeText}
                  </p>
                  <p className="text-xs sm:text-sm text-white/90 font-medium line-clamp-2">
                    {popup.title}
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom Details + Dashed Code Box + Bright Orange CTA */}
            <div className="p-5 space-y-3.5">
              {popup.description && (
                <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-300 leading-relaxed text-center">
                  {popup.description}
                </p>
              )}

              <div className="py-2.5 px-4 rounded-xl bg-[#FAF6F0] dark:bg-stone-800/80 border border-dashed border-stone-300 dark:border-stone-700 text-center">
                <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-200">
                  Use Code:{' '}
                  <span className="font-mono font-bold tracking-wider text-stone-950 dark:text-white">
                    {popup.code || 'AUTO'}
                  </span>
                </p>
                {popup.minOrder > 0 && (
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 font-mono tabular-nums">
                    Valid on orders above {currencySymbol}
                    {popup.minOrder}
                  </p>
                )}
                {(popup.startsAt || popup.expiresAt) && (
                  <p className="text-[10px] text-stone-400 mt-0.5">
                    {popup.startsAt ? `From ${new Date(popup.startsAt).toLocaleDateString()}` : ''}
                    {popup.startsAt && popup.expiresAt ? ' · ' : ''}
                    {popup.expiresAt ? `Until ${new Date(popup.expiresAt).toLocaleDateString()}` : ''}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (onClaim) onClaim(popup.code);
                  onClose();
                }}
                className="w-full min-h-[46px] px-5 py-3 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-105 active:scale-[0.99] shadow-md shadow-orange-500/20"
                style={{
                  background: `linear-gradient(135deg, ${ctaBg} 0%, ${secondaryColor} 100%)`,
                }}
              >
                <span>{popup.ctaLabel || 'Order Now'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface OfferEditorStubProps {
  title?: string;
}

export function OfferFormLabel({ title }: OfferEditorStubProps) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
      <Plus className="w-3.5 h-3.5" />
      {title}
    </span>
  );
}

export { Trash2 };
