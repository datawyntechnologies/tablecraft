import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Clock, Minus, Plus, Star, X } from 'lucide-react';
import { DishVisual } from './BrandMark';
import type { DietaryType, MenuItem, MenuModifier, OrderComboComponent } from '../shared/types';

const EASE = [0.16, 1, 0.3, 1] as const;

export interface PublicComboInfo {
  parts: OrderComboComponent[];
  /** Sum of component prices — `null` when any component is unpriced. */
  original: number | null;
  savings: number;
  unavailable: boolean;
}

interface PublicProductModalProps {
  dish: MenuItem | null;
  combo: PublicComboInfo | null;
  currency: string;
  primary: string;
  orderable: boolean;
  onClose: () => void;
  onAdd: (dish: MenuItem, qty: number, modifiers: MenuModifier[]) => void;
}

const DIETARY_TEXT: Record<DietaryType, string> = {
  veg: 'Vegetarian',
  non_veg: 'Non-Vegetarian',
  vegan: 'Vegan',
  gluten_free: 'Gluten Free',
};

function DietaryBadge({ dietary }: { dietary: DietaryType }) {
  const isNonVeg = dietary === 'non_veg';
  const color = isNonVeg ? '#DC2626' : '#16A34A';
  return (
    <span
      title={DIETARY_TEXT[dietary]}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/95 dark:bg-stone-950/95 border text-[11px] font-semibold text-stone-700 dark:text-stone-200"
      style={{ borderColor: color }}
    >
      <span className="w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center" style={{ borderColor: color }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
      </span>
      {DIETARY_TEXT[dietary]}
    </span>
  );
}

/**
 * Public-menu product detail sheet. Bottom-sheet on mobile, centered dialog
 * on desktop. Closes on Escape / backdrop tap. Add to Cart uses the parent's
 * existing cart flow — modifiers and quantity are chosen here first.
 */
export function PublicProductModal({
  dish,
  combo,
  currency,
  primary,
  orderable,
  onClose,
  onAdd,
}: PublicProductModalProps) {
  const reduceMotion = useReducedMotion();
  const [qty, setQty] = useState(1);
  const [selectedMods, setSelectedMods] = useState<MenuModifier[]>([]);

  const dishId = dish?.id;
  useEffect(() => {
    setQty(1);
    setSelectedMods([]);
  }, [dishId]);

  useEffect(() => {
    if (!dish) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dish, onClose]);

  const modsTotal = useMemo(
    () => selectedMods.reduce((s, m) => s + m.price, 0),
    [selectedMods]
  );
  const lineTotal = dish ? ((dish.price ?? 0) + modsTotal) * qty : 0;

  const toggleMod = (mod: MenuModifier) => {
    setSelectedMods((prev) =>
      prev.some((m) => m.id === mod.id) ? prev.filter((m) => m.id !== mod.id) : [...prev, mod]
    );
  };

  return (
    <AnimatePresence>
      {dish && (
        <motion.div
          key="public-product-backdrop"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-end sm:items-center sm:justify-center"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Product details: ${dish.name}`}
            initial={reduceMotion ? false : { opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 40 }}
            transition={{ duration: 0.24, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white dark:bg-[#1C1917] max-h-[92vh] sm:max-h-[85vh] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl border-t sm:border border-stone-200 dark:border-stone-800"
          >
            {/* Hero image */}
            <div className="relative h-48 sm:h-60 shrink-0 bg-stone-100 dark:bg-stone-800">
              <DishVisual
                name={dish.name}
                imageUrl={dish.imageUrl}
                category={dish.category}
                accentColor={primary}
                className="w-full h-full"
                imageWidth={1100}
              />
              <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5">
                {dish.badge && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--tc-primary)] text-white text-[10px] font-bold uppercase tracking-wide shadow-sm">
                    {dish.badge}
                  </span>
                )}
                {(dish.productType || 'single') === 'combo' && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[10px] font-bold uppercase tracking-wide shadow-sm">
                    Combo
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close product details"
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 dark:bg-stone-900/95 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 flex items-center justify-center shadow-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable details */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 dark:text-white leading-snug">
                    {dish.name}
                  </h2>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                    {dish.category}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-display font-bold text-lg text-stone-950 dark:text-white tabular-nums">
                    {dish.price == null ? '—' : `${currency}${dish.price}`}
                  </span>
                  {combo && combo.savings > 0 && combo.original != null && (
                    <p className="text-[11px] text-stone-400 leading-none mt-0.5">
                      <span className="line-through">
                        {currency}
                        {combo.original.toFixed(0)}
                      </span>{' '}
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Save {currency}
                        {combo.savings.toFixed(0)}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <DietaryBadge dietary={dish.dietary} />
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                  <Clock className="w-3 h-3" />
                  {dish.prepTimeMins} mins
                </span>
                {(dish.productType || 'single') === 'combo' && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900 text-[11px] font-bold uppercase tracking-wide">
                    Combo
                  </span>
                )}
              </div>

              {dish.description && (
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {dish.description}
                </p>
              )}

              {(dish.dietaryTags || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {dish.dietaryTags!.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-[10px] font-semibold text-stone-600 dark:text-stone-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Vendor-configured rating — only shown when actually set,
                  never fabricated. */}
              {dish.rating ? (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`w-4 h-4 ${
                          n <= Math.round(dish.rating!)
                            ? 'text-amber-500 fill-amber-500'
                            : 'text-stone-300 dark:text-stone-600'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-bold text-stone-800 dark:text-stone-200">
                    {dish.rating.toFixed(1)} / 5
                  </span>
                  <span className="text-[10px] text-stone-400">Restaurant rating</span>
                </div>
              ) : null}
              {dish.review && (
                <p className="text-xs text-stone-500 dark:text-stone-400 italic leading-relaxed">
                  &ldquo;{dish.review}&rdquo;
                </p>
              )}

              {/* Combo contents */}
              {combo && combo.parts.length > 0 && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 space-y-2">
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wide">
                    What's included
                  </p>
                  <ul className="space-y-1.5">
                    {combo.parts.map((p) => (
                      <li
                        key={p.menuItemId}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="text-stone-700 dark:text-stone-200 min-w-0">
                          <span className="font-mono text-[11px] font-bold text-stone-400 mr-1.5">
                            {p.qty}×
                          </span>
                          <span className="truncate">{p.name}</span>
                        </span>
                        <span className="font-mono text-xs text-stone-500 dark:text-stone-400 tabular-nums shrink-0">
                          {p.unitPrice == null ? '—' : `${currency}${(p.unitPrice * p.qty).toFixed(0)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="pt-2 border-t border-amber-200/70 dark:border-amber-900/60 space-y-1 text-xs">
                    {combo.original != null && (
                      <div className="flex justify-between text-stone-600 dark:text-stone-300">
                        <span>Items total</span>
                        <span className="font-mono font-semibold">
                          {currency}
                          {combo.original.toFixed(0)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-stone-600 dark:text-stone-300">
                      <span>Combo price</span>
                      <span className="font-mono font-semibold">
                        {dish.price == null ? '—' : `${currency}${dish.price}`}
                      </span>
                    </div>
                    {combo.savings > 0 && (
                      <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400">
                        <span>You save</span>
                        <span className="font-mono">
                          {currency}
                          {combo.savings.toFixed(0)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Add-ons / modifiers */}
              {dish.modifiers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-stone-800 dark:text-stone-200 uppercase tracking-wide">
                    Add-ons
                  </p>
                  {dish.modifiers.map((mod) => {
                    const checked = selectedMods.some((m) => m.id === mod.id);
                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border cursor-pointer text-sm transition-colors ${
                          checked
                            ? 'border-[var(--tc-primary)] bg-[var(--tc-primary-soft)] dark:bg-amber-950/20'
                            : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMod(mod)}
                            className="w-4 h-4 accent-[var(--tc-primary)] shrink-0"
                          />
                          <span className="text-stone-700 dark:text-stone-200 truncate">{mod.name}</span>
                        </span>
                        <span className="font-mono text-xs text-stone-500 dark:text-stone-400 tabular-nums shrink-0">
                          +{currency}
                          {mod.price}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sticky footer: qty + add to cart */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1C1917] flex items-center gap-3 shrink-0">
              <div className="inline-flex items-center rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  disabled={qty <= 1}
                  aria-label="Decrease quantity"
                  className="w-10 h-10 flex items-center justify-center cursor-pointer disabled:opacity-40"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="font-mono text-sm font-bold w-7 text-center tabular-nums">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(20, q + 1))}
                  disabled={qty >= 20}
                  aria-label="Increase quantity"
                  className="w-10 h-10 flex items-center justify-center cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                disabled={!orderable}
                onClick={() => {
                  if (!orderable) return;
                  onAdd(dish, qty, selectedMods);
                  onClose();
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl text-white text-sm font-bold shadow-sm cursor-pointer disabled:opacity-50 hover:brightness-105 transition-all"
                style={{ backgroundColor: primary }}
              >
                {orderable ? (
                  <>
                    <Check className="w-4 h-4" />
                    Add to Cart · {currency}
                    {lineTotal.toFixed(0)}
                  </>
                ) : (
                  'Sold Out'
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
