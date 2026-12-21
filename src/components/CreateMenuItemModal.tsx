import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Package, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { DietaryType, MenuItem } from '../shared/types';

const EASE = [0.16, 1, 0.3, 1] as const;

interface CreateMenuItemModalProps {
  open: boolean;
  onClose: () => void;
  /** Called with the newly created menu item (already saved server-side). */
  onCreated: (item: MenuItem) => void | Promise<void>;
  categories: string[];
  currency: string;
}

/**
 * Inline product creator used inside the combo builder. Creates a real
 * MenuItem via POST /api/vendor/menu — either a Combo Component or a
 * Common product that also appears on the public menu.
 */
export function CreateMenuItemModal({
  open,
  onClose,
  onCreated,
  categories,
  currency,
}: CreateMenuItemModalProps) {
  const { apiFetch } = useAuth();
  const reduceMotion = useReducedMotion();

  const [name, setName] = useState('');
  const [price, setPrice] = useState<number>(0);
  const [category, setCategory] = useState('');
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [dietary, setDietary] = useState<DietaryType>('veg');
  const [prepTimeMins, setPrepTimeMins] = useState(10);
  const [description, setDescription] = useState('');
  const [dietaryTagsInput, setDietaryTagsInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [available, setAvailable] = useState(true);
  const [availabilityType, setAvailabilityType] = useState<'common' | 'combo_only'>('combo_only');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  // Reset the form each time the modal opens.
  useEffect(() => {
    if (!open) return;
    setName('');
    setPrice(0);
    setCategory(categories[0] || '');
    setUseCustomCategory(categories.length === 0);
    setCustomCategory('');
    setDietary('veg');
    setPrepTimeMins(10);
    setDescription('');
    setDietaryTagsInput('');
    setImageUrl('');
    setAvailable(true);
    setAvailabilityType('combo_only');
    setError('');
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalCategory = (useCustomCategory ? customCategory : category).trim();
    if (!name.trim()) {
      setError('Product name is required.');
      return;
    }
    if (!finalCategory) {
      setError('Please choose or enter a category.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError('Enter a valid price.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const dietaryTags = dietaryTagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);
      const data = await apiFetch<{ item: MenuItem }>('/api/vendor/menu', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          category: finalCategory,
          description: description.trim(),
          price: Number(price),
          dietary,
          dietaryTags,
          prepTimeMins: Math.max(1, Number(prepTimeMins) || 10),
          imageUrl: imageUrl.trim(),
          available,
          productType: 'single',
          availabilityType,
          modifiers: [],
          comboItems: [],
        }),
      });
      await onCreated(data.item);
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Could not create the product.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900';
  const labelCls = 'block text-xs font-medium text-slate-700 mb-1';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="create-menu-item-backdrop"
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!saving) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Create new product"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Create New Product
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    It will be added to this combo automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                aria-label="Close create product dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="create-menu-item-form" onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-3.5">
              <div>
                <label className={labelCls}>Product Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Garlic Bread Sticks"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Price ({currency}) *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value) || 0)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Prep Time (mins)</label>
                  <input
                    type="number"
                    min={1}
                    value={prepTimeMins}
                    onChange={(e) => setPrepTimeMins(Number(e.target.value) || 10)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Category *</label>
                <select
                  value={useCustomCategory ? '__new__' : category}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setUseCustomCategory(true);
                      setCustomCategory('');
                    } else {
                      setUseCustomCategory(false);
                      setCategory(e.target.value);
                    }
                  }}
                  required={!useCustomCategory}
                  className={`${inputCls} bg-white`}
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="__new__">+ Create New Category...</option>
                </select>
                {useCustomCategory && (
                  <input
                    type="text"
                    required
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="New category name"
                    className={`${inputCls} mt-2`}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Dietary Type</label>
                  <select
                    value={dietary}
                    onChange={(e) => setDietary(e.target.value as DietaryType)}
                    className={`${inputCls} bg-white`}
                  >
                    <option value="veg">Veg</option>
                    <option value="non_veg">Non-Veg</option>
                    <option value="vegan">Vegan</option>
                    <option value="gluten_free">Gluten Free</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Product Image URL (optional)</label>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://..."
                    className={`${inputCls} font-mono text-xs`}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Custom Dietary Tags{' '}
                  <span className="text-slate-400 font-normal">(comma separated, optional)</span>
                </label>
                <input
                  type="text"
                  value={dietaryTagsInput}
                  onChange={(e) => setDietaryTagsInput(e.target.value)}
                  placeholder="e.g., Spicy, Nut-Free"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Description (optional)</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Product Usage Type *</label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        key: 'combo_only',
                        label: 'Combo Component',
                        hint: 'Only usable inside combos',
                      },
                      {
                        key: 'common',
                        label: 'Regular Product',
                        hint: 'Public menu + combos',
                      },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setAvailabilityType(t.key)}
                      className={`px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        availabilityType === t.key
                          ? 'border-violet-700 bg-violet-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{t.label}</span>
                      <span
                        className={`block text-[10px] mt-0.5 ${availabilityType === t.key ? 'text-violet-200' : 'text-slate-400'}`}
                      >
                        {t.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={available}
                  onChange={(e) => setAvailable(e.target.checked)}
                  className="w-4 h-4 accent-slate-900"
                />
                Available for ordering
              </label>

              {error && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}
            </form>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="create-menu-item-form"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Creating...' : 'Create & Add to Combo'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
