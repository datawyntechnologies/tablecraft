import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock,
  Edit3,
  Eye,
  FolderPlus,
  Minus,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { DishVisual } from '../../components/BrandMark';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { CreateMenuItemModal } from '../../components/CreateMenuItemModal';
import { Modal } from '../../components/Modal';
import { Pagination } from '../../components/Pagination';
import { ViewToggle } from '../../components/ViewToggle';
import { useViewModePreference } from '../../hooks/useViewModePreference';
import type { ComboComponent, DietaryType, MenuItem, MenuModifier } from '../../shared/types';

const MENU_PAGE_SIZE = 12;

const IMAGE_PRESETS = [
  { label: 'No Photo (Clean Typographic Card)', url: '' },
  { label: 'Truffle Tagliatelle', url: '/src/assets/images/dish_truffle_pasta_1796549761106.jpg' },
  { label: 'Wood-Fired Pizza', url: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg' },
  { label: 'Double Smash Burger', url: '/src/assets/images/dish_smash_burger_1796549761486.jpg' },
  { label: 'Ceremonial Matcha & Croissant', url: '/src/assets/images/dish_matcha_latte_1796549760961.jpg' },
];

const DIETARY_LABELS: Record<DietaryType, string> = {
  veg: 'Vegetarian',
  non_veg: 'Non-Veg',
  vegan: 'Vegan',
  gluten_free: 'Gluten Free',
};

export default function VendorMenuPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, menuItems, reload, ensureModules, isModuleReady } = useVendorWorkspace();

  useEffect(() => {
    void ensureModules('menu');
  }, [ensureModules]);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'single' | 'combo'>('all');
  const [usageFilter, setUsageFilter] = useState<'all' | 'common' | 'combo_only'>('all');
  const [viewMode, setViewMode] = useViewModePreference('tc_view_vendor_menu', 'grid');
  const [page, setPage] = useState(1);

  // Separate Category Management state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryFeedback, setCategoryFeedback] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState<string | null>(null);
  const [deletingCategory, setDeletingCategory] = useState(false);

  // View Dish Details Modal
  const [viewDish, setViewDish] = useState<MenuItem | null>(null);

  // Delete Dish Confirmation Modal
  const [deleteDishTarget, setDeleteDishTarget] = useState<MenuItem | null>(null);
  const [deletingDish, setDeletingDish] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [bulkError, setBulkError] = useState('');

  // Add / Edit Dish Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState<number | null>(320);
  const [dietary, setDietary] = useState<DietaryType>('veg');
  const [dietaryTags, setDietaryTags] = useState<string[]>([]);
  const [newDietaryTag, setNewDietaryTag] = useState('');
  const [prepTimeMins, setPrepTimeMins] = useState(10);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [available, setAvailable] = useState(true);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [badge, setBadge] = useState('');
  const [modifiers, setModifiers] = useState<MenuModifier[]>([]);
  const [productType, setProductType] = useState<'single' | 'combo'>('single');
  const [availabilityType, setAvailabilityType] = useState<'common' | 'combo_only'>('common');
  const [comboItems, setComboItems] = useState<ComboComponent[]>([]);
  const [comboSearch, setComboSearch] = useState('');
  const [createComponentOpen, setCreateComponentOpen] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  const categories = useMemo(() => {
    const saved = vendor?.settings.menuCategories || [];
    const fromDishes = menuItems.map((m) => m.category.trim()).filter(Boolean);
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const c of [...saved, ...fromDishes]) {
      const norm = c.trim();
      if (!norm) continue;
      const lower = norm.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        combined.push(norm);
      }
    }
    return combined;
  }, [vendor?.settings.menuCategories, menuItems]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of menuItems) {
      const c = item.category.trim();
      map.set(c, (map.get(c) || 0) + 1);
    }
    return map;
  }, [menuItems]);

  if (!vendor) return null;
  const cur = vendor.settings.currencySymbol;
  const canCreateDish = can('menu', 'create');
  const canEditDish = can('menu', 'edit');
  const canDeleteDish = can('menu', 'delete');
  const canCreateCat = can('categories', 'create');
  const canDeleteCat = can('categories', 'delete');

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setCategoryError('');
    setCategoryFeedback('');
    setAddingCategory(true);
    try {
      await apiFetch('/api/vendor/categories', {
        method: 'POST',
        body: JSON.stringify({ name: trimmed }),
      });
      setNewCategoryName('');
      setCategoryFeedback(`Category "${trimmed}" added.`);
      await reload();
    } catch (err) {
      setCategoryError((err as Error).message);
    } finally {
      setAddingCategory(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCategoryTarget) return;
    setDeletingCategory(true);
    setCategoryError('');
    try {
      await apiFetch(`/api/vendor/categories/${encodeURIComponent(deleteCategoryTarget)}`, {
        method: 'DELETE',
      });
      if (categoryFilter === deleteCategoryTarget) {
        setCategoryFilter('all');
      }
      setCategoryFeedback(`Category "${deleteCategoryTarget}" removed.`);
      setDeleteCategoryTarget(null);
      await reload();
    } catch (err) {
      setCategoryError((err as Error).message);
      setDeleteCategoryTarget(null);
    } finally {
      setDeletingCategory(false);
    }
  };

  // Combo picker: only single products from this vendor's own menu, excluding
  // the item being edited (no nested combos, enforced again server-side).
  // Products already in the combo stay listed — clicking again adds +1 qty.
  const comboCandidates = useMemo(() => {
    const q = comboSearch.trim().toLowerCase();
    return menuItems.filter(
      (m) =>
        m.id !== editing?.id &&
        (m.productType || 'single') === 'single' &&
        (!q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q))
    );
  }, [menuItems, editing?.id, comboSearch]);

  // Combo component pricing: components may have no individual price (null),
  // so totals only count priced components and track how many are unpriced.
  const comboPriceSummary = (items: ComboComponent[]) => {
    let knownTotal = 0;
    let unpriced = 0;
    for (const c of items) {
      const m = menuItems.find((x) => x.id === c.menuItemId);
      const qty = Math.max(1, c.qty || 1);
      if (m?.price == null) {
        unpriced += 1;
      } else {
        knownTotal += m.price * qty;
      }
    }
    return { knownTotal, unpriced, allPriced: unpriced === 0 && items.length > 0 };
  };

  const comboSummary = useMemo(() => comboPriceSummary(comboItems), [comboItems, menuItems]);

  const comboSummaryFor = (item: MenuItem) => comboPriceSummary(item.comboItems || []);

  // Add an existing product to the combo — duplicates merge by +1 qty (max 20).
  const addComboComponent = (menuItemId: string) => {
    setComboItems((prev) =>
      prev.some((c) => c.menuItemId === menuItemId)
        ? prev.map((c) =>
            c.menuItemId === menuItemId ? { ...c, qty: Math.min(20, c.qty + 1) } : c
          )
        : [...prev, { menuItemId, qty: 1 }]
    );
  };

  const setComboComponentQty = (menuItemId: string, qty: number) => {
    setComboItems((prev) =>
      prev.map((c) =>
        c.menuItemId === menuItemId ? { ...c, qty: Math.max(1, Math.min(20, qty)) } : c
      )
    );
  };

  // Combo components may carry an optional individual price. Editing it here
  // updates the component product itself (only allowed for combo_only items —
  // common products keep their menu price).
  const updateComponentPrice = async (menuItemId: string, raw: string) => {
    const trimmed = raw.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      setSaveError('Enter a valid price or leave it empty.');
      return;
    }
    try {
      await apiFetch(`/api/vendor/menu/${menuItemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ price: value }),
      });
      await reload();
    } catch (err) {
      setSaveError((err as Error).message || 'Could not update the component price.');
    }
  };

  // Names of combo products that reference a given menu item as a component.
  const combosUsing = (itemId: string): string[] =>
    menuItems
      .filter(
        (m) =>
          (m.productType || 'single') === 'combo' &&
          (m.comboItems || []).some((c) => c.menuItemId === itemId)
      )
      .map((m) => m.name);

  // For combo products: names of components that are missing, unavailable,
  // or themselves combos — those combos can't be ordered until fixed.
  const comboIssues = (item: MenuItem): string[] => {
    if ((item.productType || 'single') !== 'combo') return [];
    const issues: string[] = [];
    for (const c of item.comboItems || []) {
      const m = menuItems.find((x) => x.id === c.menuItemId);
      if (!m) {
        issues.push('a removed product');
      } else if ((m.productType || 'single') === 'combo') {
        issues.push(`${m.name} (nested combo)`);
      } else if (m.available === false) {
        issues.push(`${m.name} (sold out)`);
      }
    }
    return issues;
  };

  const openNew = () => {
    setEditing(null);
    setName('');
    setCategory(categories[0] || '');
    setUseCustomCategory(categories.length === 0);
    setCustomCategory(categories.length === 0 ? 'Signature Dishes' : '');
    setDescription('');
    setPrice(320);
    setDietary('veg');
    setDietaryTags([]);
    setNewDietaryTag('');
    setPrepTimeMins(10);
    setImageUrl('');
    setImageError('');
    setAvailable(true);
    setRating(0);
    setReview('');
    setBadge('');
    setModifiers([]);
    setProductType('single');
    setAvailabilityType('common');
    setComboItems([]);
    setComboSearch('');
    setDrawerOpen(true);
  };

  const openEdit = (item: MenuItem) => {
    setEditing(item);
    setName(item.name);
    const inList = categories.some((c) => c.toLowerCase() === item.category.trim().toLowerCase());
    setCategory(item.category);
    setUseCustomCategory(!inList);
    setCustomCategory(!inList ? item.category : '');
    setDescription(item.description);
    setPrice(item.price);
    setDietary(item.dietary);
    setDietaryTags([...(item.dietaryTags || [])]);
    setNewDietaryTag('');
    setPrepTimeMins(item.prepTimeMins);
    setImageUrl(item.imageUrl);
    setImageError('');
    setAvailable(item.available);
    setRating(item.rating || 0);
    setReview(item.review || '');
    setBadge(item.badge || '');
    setModifiers(item.modifiers.map((m) => ({ ...m })));
    setProductType(item.productType || 'single');
    setAvailabilityType(item.availabilityType || 'common');
    setComboItems((item.comboItems || []).map((c) => ({ ...c })));
    setComboSearch('');
    setDrawerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalCategory = (useCustomCategory ? customCategory : category).trim();
    if (!finalCategory) return;
    if (productType === 'combo' && comboItems.length === 0) {
      setSaveError('A combo product needs at least one component item.');
      return;
    }
    const priceRequired = productType === 'combo' || availabilityType === 'common';
    if (priceRequired && (price == null || !Number.isFinite(price) || price < 0)) {
      setSaveError('A selling price is required for this product type.');
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      const payload = {
        name,
        category: finalCategory,
        description,
        price,
        dietary,
        dietaryTags,
        prepTimeMins: Number(prepTimeMins),
        imageUrl,
        available,
        rating,
        review,
        badge,
        modifiers,
        productType,
        availabilityType: productType === 'combo' ? 'common' : availabilityType,
        comboItems: productType === 'combo' ? comboItems : [],
      };
      if (editing) {
        await apiFetch(`/api/vendor/menu/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/vendor/menu', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setDrawerOpen(false);
      await reload();
    } catch (err) {
      setSaveError((err as Error).message || 'Could not save dish.');
    } finally {
      setSaving(false);
    }
  };

  const addDietaryTag = () => {
    const tag = newDietaryTag.trim().slice(0, 40);
    if (!tag) return;
    setDietaryTags((prev) =>
      prev.some((t) => t.toLowerCase() === tag.toLowerCase()) ? prev : [...prev, tag]
    );
    setNewDietaryTag('');
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError('');
    if (file.size > 2_000_000) {
      setImageError('Image must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleAvailability = async (item: MenuItem) => {
    await apiFetch(`/api/vendor/menu/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ available: !item.available }),
    });
  };

  const handleConfirmDeleteDish = async () => {
    if (!deleteDishTarget) return;
    setDeletingDish(true);
    try {
      // Products referenced by combos need an explicit force flag — the
      // ConfirmDeleteModal description already warns about affected combos.
      const used = combosUsing(deleteDishTarget.id);
      const suffix = used.length > 0 ? '?force=true' : '';
      await apiFetch(`/api/vendor/menu/${deleteDishTarget.id}${suffix}`, { method: 'DELETE' });
      if (viewDish?.id === deleteDishTarget.id) {
        setViewDish(null);
      }
      setDeleteDishTarget(null);
    } finally {
      setDeletingDish(false);
    }
  };

  const filtered = menuItems.filter((m) => {
    const matchCat = categoryFilter === 'all' || m.category === categoryFilter;
    const matchType = typeFilter === 'all' || (m.productType || 'single') === typeFilter;
    const matchUsage =
      usageFilter === 'all' || (m.availabilityType || 'common') === usageFilter;
    const matchQ =
      !search.trim() ||
      m.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      m.category.toLowerCase().includes(search.trim().toLowerCase());
    return matchCat && matchType && matchUsage && matchQ;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / MENU_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = filtered.slice(
    (safePage - 1) * MENU_PAGE_SIZE,
    safePage * MENU_PAGE_SIZE
  );

  const allFilteredSelected = filtered.length > 0 && filtered.every((m) => selectedIds.includes(m.id));

  const toggleSelectDish = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllDishes = () => {
    setSelectedIds(allFilteredSelected ? [] : filtered.map((m) => m.id));
  };

  const handleBulkDeleteDishes = async () => {
    if (!bulkDeleteIds) return;
    setDeletingDish(true);
    setBulkError('');
    try {
      const results = await Promise.allSettled(
        bulkDeleteIds.map((id) => apiFetch(`/api/vendor/menu/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = bulkDeleteIds.filter((_, i) => results[i].status === 'fulfilled');
      if (viewDish && succeededIds.includes(viewDish.id)) {
        setViewDish(null);
      }
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      setBulkDeleteIds(null);
      if (failed > 0) {
        setBulkError(`${failed} dish(es) could not be deleted.`);
      }
    } finally {
      setDeletingDish(false);
    }
  };

  if (!isModuleReady('menu')) {
    return (
      <VendorLayout moduleKey="menu" title="Menu Management">
        <div className="flex items-center justify-center py-24">
          <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
        </div>
      </VendorLayout>
    );
  }

  return (
    <VendorLayout moduleKey="menu" title="Menu Management">
      <div className="space-y-6">
        {/* Separate Category Management Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-950 flex items-center gap-2">
                <Tag className="w-4 h-4 text-slate-700" />
                Menu Categories
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Add and organize categories separately. Saved categories automatically populate the Dish Category dropdown.
              </p>
            </div>

            {canCreateCat && (
            <form onSubmit={handleAddCategory} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g., Starters, Wood-Fired Pizza, Desserts..."
                className="w-full sm:w-64 px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="submit"
                disabled={addingCategory || !newCategoryName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                {addingCategory ? 'Adding...' : 'Add Category'}
              </button>
            </form>
            )}
          </div>

          {(categoryError || categoryFeedback) && (
            <div
              className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 ${
                categoryError
                  ? 'bg-red-50 border border-red-200 text-red-700'
                  : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              }`}
            >
              <span>{categoryError || categoryFeedback}</span>
              <button
                type="button"
                onClick={() => {
                  setCategoryError('');
                  setCategoryFeedback('');
                }}
                className="p-0.5 hover:opacity-70 cursor-pointer"
                aria-label="Dismiss category notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>All Dishes</span>
              <span className="font-mono text-[11px] opacity-75">({menuItems.length})</span>
            </button>

            {categories.map((cat) => {
              const count = categoryCounts.get(cat) || 0;
              const active = categoryFilter === cat;
              return (
                <div
                  key={cat}
                  className={`inline-flex items-center rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setCategoryFilter(active ? 'all' : cat)}
                    className="pl-3 pr-2 py-1.5 flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{cat}</span>
                    <span className="font-mono text-[11px] opacity-75">({count})</span>
                  </button>
                  {canDeleteCat && (
                  <button
                    type="button"
                    onClick={() => setDeleteCategoryTarget(cat)}
                    title={`Delete category ${cat}`}
                    aria-label={`Delete category ${cat}`}
                    className={`pr-2 pl-1 py-1.5 rounded-r-lg cursor-pointer transition-colors ${
                      active
                        ? 'text-slate-300 hover:text-red-300'
                        : 'text-slate-400 hover:text-red-600'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                  )}
                </div>
              );
            })}

            {categories.length === 0 && (
              <span className="text-xs text-slate-400">No categories yet — add one above to start organizing dishes.</span>
            )}
          </div>
        </section>

        {/* Dish Toolbar + Grid/Table View Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes..."
                className="pl-9 pr-4 py-2 rounded-lg border border-slate-300 bg-white text-sm w-60"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              aria-label="Filter by product type"
            >
              <option value="all">All Products</option>
              <option value="single">Single Products</option>
              <option value="combo">Combo Products</option>
            </select>

            <select
              value={usageFilter}
              onChange={(e) => setUsageFilter(e.target.value as typeof usageFilter)}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              aria-label="Filter by product usage"
            >
              <option value="all">All Usage</option>
              <option value="common">Regular Products</option>
              <option value="combo_only">Combo Components</option>
            </select>

            <span className="text-xs text-slate-500 whitespace-nowrap">
              {filtered.length} {filtered.length === 1 ? 'product' : 'products'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {canDeleteDish && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkDeleteIds(selectedIds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected ({selectedIds.length})
              </button>
            )}
            <ViewToggle mode={viewMode} onChange={setViewMode} />
            {canCreateDish && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-sm font-medium cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: vendor.settings.primaryColor }}
            >
              <Plus className="w-4 h-4" />
              Add Dish
            </button>
            )}
          </div>
        </div>

        {/* Dishes View: Grid Cards vs Structured Table */}
        {bulkError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {bulkError}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            No dishes match your search or selected category.
          </div>
        ) : viewMode === 'grid' ? (
          <div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {pagedItems.map((item) => (
              <div
                key={item.id}
                className={`relative bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between ${
                  !item.available ? 'opacity-70' : ''
                } ${canDeleteDish && selectedIds.includes(item.id) ? 'ring-2 ring-red-300 border-red-200' : ''}`}
              >
                {canDeleteDish && (
                  <label className="absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/90 border border-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelectDish(item.id)}
                      className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                    />
                    Select
                  </label>
                )}
                <div>
                  <div className="h-40 bg-slate-100 relative overflow-hidden">
                    <DishVisual
                      name={item.name}
                      imageUrl={item.imageUrl}
                      category={item.category}
                      accentColor={vendor.settings.primaryColor}
                    />
                  </div>
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display font-bold text-slate-950 text-base">{item.name}</h3>
                      <span className="font-mono font-bold text-slate-950 text-sm shrink-0 tabular-nums">
                        {item.price == null ? '—' : `${cur}${item.price}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {item.category} · {DIETARY_LABELS[item.dietary]} · {item.prepTimeMins} min
                      {item.badge ? ` · Badge: ${item.badge}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {item.productType === 'combo' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold uppercase tracking-wide">
                          Combo
                        </span>
                      )}
                      {item.availabilityType === 'combo_only' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-200 text-[10px] font-bold uppercase tracking-wide">
                          Combo Component
                        </span>
                      )}
                    </div>
                    {item.productType === 'combo' && (
                      <p className="text-[11px] font-semibold text-amber-700">
                        Combo · {item.comboItems?.length || 0} items
                        {comboSummaryFor(item).allPriced
                          ? ` · Was ${cur}${comboSummaryFor(item).knownTotal.toFixed(0)}`
                          : ''}
                      </p>
                    )}
                    {(() => {
                      const issues = comboIssues(item);
                      return issues.length > 0 ? (
                        <p className="text-[11px] font-semibold text-red-600">
                          Combo unavailable — {issues.join(', ')}
                        </p>
                      ) : null;
                    })()}
                    {combosUsing(item.id).length > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Used in: {combosUsing(item.id).join(', ')}
                      </p>
                    )}
                    <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>
                    {item.dietaryTags && item.dietaryTags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {item.dietaryTags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {item.modifiers.length > 0 && (
                      <p className="text-[11px] text-slate-500 pt-1">
                        Add-ons: {item.modifiers.map((m) => m.name).join(', ')}
                      </p>
                    )}
                    {item.rating ? (
                      <div className="flex items-center gap-1 pt-1">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`w-3 h-3 ${n <= item.rating! ? 'text-amber-500 fill-amber-500' : 'text-slate-300'}`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] font-semibold text-slate-600">{item.rating}</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                  <button
                    type="button"
                    onClick={() => toggleAvailability(item)}
                    className={`text-xs font-semibold px-2.5 py-1 rounded cursor-pointer ${
                      item.available
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {item.available ? 'In Stock' : 'Sold Out'}
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewDish(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      aria-label={`View ${item.name}`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    {canEditDish && (
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                      aria-label={`Edit ${item.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    )}
                    {canDeleteDish && (
                    <button
                      type="button"
                      onClick={() => setDeleteDishTarget(item)}
                      className="p-1.5 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {filtered.length > MENU_PAGE_SIZE && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <Pagination
                total={filtered.length}
                page={safePage}
                pageSize={MENU_PAGE_SIZE}
                onPageChange={setPage}
                itemLabel="dishes"
              />
            </div>
          )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    {canDeleteDish && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllDishes}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                          aria-label="Select all dishes"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4">Dish</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Dietary</th>
                    <th className="py-3 px-4">Prep</th>
                    <th className="py-3 px-4">Price</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pagedItems.map((item) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 transition-colors ${!item.available ? 'opacity-70' : ''} ${
                        selectedIds.includes(item.id) ? 'bg-red-50/40' : ''
                      }`}
                    >
                      {canDeleteDish && (
                        <td className="py-3 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelectDish(item.id)}
                            className="w-4 h-4 accent-slate-900 cursor-pointer"
                            aria-label={`Select dish ${item.name}`}
                          />
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-10 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                            <DishVisual
                              name={item.name}
                              imageUrl={item.imageUrl}
                              category={item.category}
                              accentColor={vendor.settings.primaryColor}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-950 truncate max-w-[220px] flex items-center gap-1.5">
                              {item.name}
                              {item.productType === 'combo' && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[9px] font-bold uppercase tracking-wide shrink-0">
                                  Combo
                                </span>
                              )}
                              {item.availabilityType === 'combo_only' && (
                                <span className="px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-200 text-[9px] font-bold uppercase tracking-wide shrink-0">
                                  Combo Component
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500 truncate max-w-[240px]">
                              {item.description || 'No description'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">{item.category}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {DIETARY_LABELS[item.dietary]}
                        {item.dietaryTags && item.dietaryTags.length > 0 && (
                          <span className="text-slate-400"> +{item.dietaryTags.length} tag{item.dietaryTags.length > 1 ? 's' : ''}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{item.prepTimeMins} min</td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-950 tabular-nums">
                        {item.price == null ? '—' : `${cur}${item.price}`}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleAvailability(item)}
                          disabled={!canEditDish}
                          className={`text-xs font-semibold px-2.5 py-1 rounded cursor-pointer ${
                            item.available
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {item.available ? 'In Stock' : 'Sold Out'}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewDish(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View
                          </button>
                          {canEditDish && (
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          )}
                          {canDeleteDish && (
                          <button
                            type="button"
                            onClick={() => setDeleteDishTarget(item)}
                            className="p-1.5 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              total={filtered.length}
              page={safePage}
              pageSize={MENU_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="dishes"
            />
          </div>
        )}
      </div>

      {/* View Dish Details Modal Popup */}
      <AnimatePresence>
      {viewDish && (
        <Modal
          onClose={() => setViewDish(null)}
          panelClassName="max-w-lg max-h-[90vh] flex flex-col"
          ariaLabel={`Dish details: ${viewDish.name}`}
        >
            <div className="relative h-52 bg-slate-100 shrink-0">
              <DishVisual
                name={viewDish.name}
                imageUrl={viewDish.imageUrl}
                category={viewDish.category}
                accentColor={vendor.settings.primaryColor}
              />
              <button
                type="button"
                onClick={() => setViewDish(null)}
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/95 border border-slate-200 text-slate-700 hover:bg-white flex items-center justify-center shadow-sm cursor-pointer"
                aria-label="Close dish details"
              >
                <X className="w-4 h-4" />
              </button>
              <span
                className={`absolute bottom-3 left-3 px-2.5 py-1 rounded-md text-xs font-semibold shadow-xs ${
                  viewDish.available
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-white'
                }`}
              >
                {viewDish.available ? 'In Stock' : 'Sold Out'}
              </span>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="inline-block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {viewDish.category}
                  </span>
                  <h2 className="font-display text-xl font-bold text-slate-950 mt-0.5">{viewDish.name}</h2>
                </div>
                <span className="font-mono text-xl font-bold text-slate-950 tabular-nums shrink-0">
                  {viewDish.price == null ? '—' : `${cur}${viewDish.price}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="px-2.5 py-1 rounded-md bg-slate-100 font-medium text-slate-800">
                  {DIETARY_LABELS[viewDish.dietary]}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 font-medium text-slate-800">
                  <Clock className="w-3.5 h-3.5" />
                  {viewDish.prepTimeMins} mins prep
                </span>
                {(viewDish.dietaryTags || []).map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-medium text-slate-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {viewDish.productType === 'combo' ? (
                  <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                    Combo Product
                  </span>
                ) : viewDish.availabilityType === 'combo_only' ? (
                  <span className="px-2.5 py-1 rounded-md bg-violet-100 text-violet-800 border border-violet-200 text-[11px] font-semibold">
                    Combo Component — hidden from the public menu, used inside combos
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                    Regular Product — sold individually & usable in combos
                  </span>
                )}
              </div>

              {combosUsing(viewDish.id).length > 0 && (
                <p className="text-[11px] text-slate-500">
                  Used as a component in: <span className="font-semibold text-slate-700">{combosUsing(viewDish.id).join(', ')}</span>
                </p>
              )}
              {comboIssues(viewDish).length > 0 && (
                <p className="text-[11px] font-semibold text-red-600">
                  This combo cannot be ordered until fixed — unavailable components: {comboIssues(viewDish).join(', ')}
                </p>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1">Description</p>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {viewDish.description || 'No description provided for this dish.'}
                </p>
              </div>

              {viewDish.productType === 'combo' && (viewDish.comboItems || []).length > 0 && (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-800">
                    Combo includes ({viewDish.comboItems!.length} products)
                  </p>
                  {viewDish.comboItems!.map((c) => {
                    const m = menuItems.find((x) => x.id === c.menuItemId);
                    return (
                      <div key={c.menuItemId} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">
                          <span className="font-mono font-semibold mr-1">{c.qty}×</span>
                          {m?.name || 'Unknown item'}
                        </span>
                        <span className="font-mono text-slate-500">
                          {m?.price != null ? `${cur}${(m.price * c.qty).toFixed(0)}` : 'No price'}
                        </span>
                      </div>
                    );
                  })}
                  {comboSummaryFor(viewDish).allPriced &&
                    viewDish.price != null &&
                    comboSummaryFor(viewDish).knownTotal > viewDish.price && (
                    <p className="text-[11px] font-semibold text-emerald-700 pt-1">
                      Combo price {cur}
                      {viewDish.price} — customer saves {cur}
                      {(comboSummaryFor(viewDish).knownTotal - viewDish.price).toFixed(0)} vs buying separately.
                    </p>
                  )}
                </div>
              )}

              {viewDish.rating ? (
                <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/70">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`w-4 h-4 ${n <= viewDish.rating! ? 'text-amber-500 fill-amber-500' : 'text-amber-200'}`}
                        />
                      ))}
                    </div>
                    <span className="text-sm font-bold text-slate-900">{viewDish.rating} / 5</span>
                    <span className="text-[11px] text-slate-500">Restaurant rating</span>
                  </div>
                  {viewDish.review && (
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">&ldquo;{viewDish.review}&rdquo;</p>
                  )}
                </div>
              ) : null}

              <div className="pt-3 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Add-ons &amp; Modifiers ({viewDish.modifiers.length})
                </p>
                {viewDish.modifiers.length === 0 ? (
                  <p className="text-xs text-slate-400">No optional add-ons configured.</p>
                ) : (
                  <div className="space-y-1.5">
                    {viewDish.modifiers.map((mod) => (
                      <div
                        key={mod.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                      >
                        <span className="font-medium text-slate-800">{mod.name}</span>
                        <span className="font-mono font-semibold text-slate-950">
                          +{cur}
                          {mod.price}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              {canDeleteDish && (
              <button
                type="button"
                onClick={() => setDeleteDishTarget(viewDish)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Dish
              </button>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewDish(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
                {canEditDish && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewDish;
                    setViewDish(null);
                    openEdit(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Dish
                </button>
                )}
              </div>
            </div>
        </Modal>
      )}
      </AnimatePresence>

      {/* Add / Edit Dish Slide-Over Drawer */}
      <AnimatePresence>
      {drawerOpen && (
        <motion.div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setDrawerOpen(false)}
        >
          <motion.div
            className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">
                {editing ? `Edit ${editing.name}` : 'Add Menu Dish'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Dish Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'single', label: 'Single Product', hint: 'One item' },
                      { key: 'combo', label: 'Combo Product', hint: 'Bundle of items' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setProductType(t.key)}
                      className={`px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        productType === t.key
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{t.label}</span>
                      <span className={`block text-[10px] mt-0.5 ${productType === t.key ? 'text-slate-300' : 'text-slate-400'}`}>
                        {t.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              {productType === 'single' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Usage</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          key: 'common',
                          label: 'Regular Product',
                          hint: 'Public menu + usable in combos',
                        },
                        {
                          key: 'combo_only',
                          label: 'Combo Component',
                          hint: 'Hidden from menu — combo component',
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
                        <span className={`block text-[10px] mt-0.5 ${availabilityType === t.key ? 'text-violet-200' : 'text-slate-400'}`}>
                          {t.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                  {availabilityType === 'combo_only' && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      This product will not appear on the public menu and cannot be ordered on its own.
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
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
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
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
                      className="w-full mt-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Price ({cur})
                    {productType === 'single' && availabilityType === 'combo_only' && (
                      <span className="text-slate-400 font-normal"> — optional</span>
                    )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    required={productType === 'combo' || availabilityType === 'common'}
                    value={price ?? ''}
                    onChange={(e) =>
                      setPrice(e.target.value === '' ? null : Number(e.target.value))
                    }
                    placeholder={
                      productType === 'single' && availabilityType === 'combo_only'
                        ? 'No individual price'
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Dietary Tag</label>
                  <select
                    value={dietary}
                    onChange={(e) => setDietary(e.target.value as DietaryType)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="veg">Veg</option>
                    <option value="non_veg">Non-Veg</option>
                    <option value="vegan">Vegan</option>
                    <option value="gluten_free">Gluten Free</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prep Time (mins)</label>
                  <input
                    type="number"
                    min={1}
                    value={prepTimeMins}
                    onChange={(e) => setPrepTimeMins(Number(e.target.value) || 10)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Custom Dietary Tags <span className="text-slate-400 font-normal">(e.g. Spicy, Nut-Free, Contains Dairy)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDietaryTag}
                    onChange={(e) => setNewDietaryTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addDietaryTag();
                      }
                    }}
                    placeholder="Type a tag and press Enter"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <button
                    type="button"
                    onClick={addDietaryTag}
                    disabled={!newDietaryTag.trim()}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Add Tag
                  </button>
                </div>
                {dietaryTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {dietaryTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => setDietaryTags((prev) => prev.filter((t) => t !== tag))}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Remove tag ${tag}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dish Rating &amp; Review <span className="text-slate-400 font-normal">(shown on the public menu)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(rating === n ? 0 : n)}
                      className="p-1 cursor-pointer"
                      aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          n <= rating ? 'text-amber-500 fill-amber-500' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                  {rating > 0 && (
                    <button
                      type="button"
                      onClick={() => setRating(0)}
                      className="ml-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                  maxLength={500}
                  placeholder="e.g., Our chef's signature — rich truffle cream sauce."
                  className="w-full mt-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dish Badge <span className="text-slate-400 font-normal">(optional label shown on the dish image, e.g. Chef's Special, New)</span>
                </label>
                <input
                  type="text"
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  maxLength={30}
                  placeholder="e.g., Chef's Special"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Dish Image Preset or URL</label>
                <select
                  value={IMAGE_PRESETS.some((p) => p.url === imageUrl) ? imageUrl : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setImageUrl(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white mb-2"
                >
                  {IMAGE_PRESETS.map((p) => (
                    <option key={p.label} value={p.url}>
                      {p.label}
                    </option>
                  ))}
                  <option value="custom">Custom Image URL</option>
                </select>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="/src/assets/images/... or https://..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium cursor-pointer hover:bg-slate-100 shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                    <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                  </label>
                </div>
                {imageError && <p className="text-xs text-red-600 mt-1.5">{imageError}</p>}
                {imageUrl && (
                  <div className="mt-2 h-24 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                    <DishVisual
                      name={name || 'Dish'}
                      imageUrl={imageUrl}
                      category={category}
                      accentColor={vendor.settings.primaryColor}
                    />
                  </div>
                )}
              </div>

              {/* Combo Items Builder — fixed bundles of existing menu products */}
              {productType === 'combo' && (
                <div className="pt-2 border-t border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">Combo Items</span>
                    <span className="text-[10px] text-slate-400">
                      Customers buy this as one item
                    </span>
                  </div>

                  {/* Component list */}
                  {comboItems.length > 0 && (
                    <div className="space-y-1.5">
                      {comboItems.map((c) => {
                        const m = menuItems.find((x) => x.id === c.menuItemId);
                        const isComboComponent = m?.availabilityType === 'combo_only';
                        const inComboQty = c.qty;
                        return (
                          <div
                            key={c.menuItemId}
                            className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50"
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-slate-800 truncate">
                                {m?.name || 'Unknown item'}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {m ? `${m.category} · ${DIETARY_LABELS[m.dietary]}` : ''}
                                {isComboComponent ? ' · Combo Component' : ''}
                              </p>
                            </div>
                            {/* Qty stepper */}
                            <div className="inline-flex items-center rounded-md border border-slate-300 bg-white shrink-0">
                              <button
                                type="button"
                                onClick={() => setComboComponentQty(c.menuItemId, inComboQty - 1)}
                                disabled={inComboQty <= 1}
                                className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                aria-label={`Decrease quantity of ${m?.name || 'item'}`}
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-7 text-center text-xs font-mono font-semibold text-slate-800">
                                {inComboQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => setComboComponentQty(c.menuItemId, inComboQty + 1)}
                                disabled={inComboQty >= 20}
                                className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                aria-label={`Increase quantity of ${m?.name || 'item'}`}
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            {/* Individual price — editable only for combo components */}
                            {isComboComponent ? (
                              <input
                                type="number"
                                min={0}
                                key={`${c.menuItemId}-${m?.price ?? 'none'}`}
                                defaultValue={m?.price ?? ''}
                                onBlur={(e) => {
                                  const next = e.target.value.trim();
                                  const current = m?.price == null ? '' : String(m.price);
                                  if (next !== current) void updateComponentPrice(c.menuItemId, next);
                                }}
                                placeholder="No price"
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 text-[11px] font-mono text-center bg-white"
                                aria-label={`Individual price for ${m?.name || 'item'} (optional)`}
                                title="Individual price (optional) — used for combo value display"
                              />
                            ) : (
                              <span className="font-mono text-[10px] text-slate-400 shrink-0 w-14 text-right">
                                {m?.price != null ? `${cur}${m.price}` : 'No price'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setComboItems((prev) => prev.filter((x) => x.menuItemId !== c.menuItemId))
                              }
                              className="p-1 text-red-600 cursor-pointer shrink-0"
                              aria-label={`Remove ${m?.name || 'item'} from combo`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add existing product — searchable click-to-add list */}
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={comboSearch}
                        onChange={(e) => setComboSearch(e.target.value)}
                        placeholder="Search products to add..."
                        className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    {comboCandidates.length > 0 ? (
                      <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-44 overflow-y-auto">
                        {comboCandidates.slice(0, 8).map((m) => {
                          const alreadyQty = comboItems.find((c) => c.menuItemId === m.id)?.qty;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => addComboComponent(m.id)}
                              className="w-full flex items-center gap-2 px-2.5 py-2 text-left hover:bg-slate-50 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="flex-1 min-w-0">
                                <span className="block text-xs font-medium text-slate-800 truncate">
                                  {m.name}
                                </span>
                                <span className="block text-[10px] text-slate-400 truncate">
                                  {m.category} · {DIETARY_LABELS[m.dietary]}
                                  {m.availabilityType === 'combo_only' ? ' · Combo Component' : ''}
                                </span>
                              </span>
                              {alreadyQty ? (
                                <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                                  In combo ×{alreadyQty}
                                </span>
                              ) : null}
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                {m.price != null ? `${cur}${m.price}` : 'No price'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-400 px-1">
                        {comboSearch.trim()
                          ? 'No matching products.'
                          : 'No single products available — create one below.'}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setCreateComponentOpen(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:border-slate-400 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create New Product
                    </button>
                  </div>

                  {/* Live price summary */}
                  {comboItems.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-1 text-xs">
                      {comboSummary.allPriced ? (
                        <>
                          <div className="flex justify-between text-slate-600">
                            <span>Items total (individual prices)</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {cur}
                              {comboSummary.knownTotal.toFixed(0)}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>Combo selling price</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {price != null ? `${cur}${price}` : '—'}
                            </span>
                          </div>
                          {price != null && comboSummary.knownTotal > price && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>Customer saves</span>
                              <span className="font-mono">
                                {cur}
                                {(comboSummary.knownTotal - price).toFixed(0)}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {comboSummary.knownTotal > 0 && (
                            <div className="flex justify-between text-slate-600">
                              <span>Known items subtotal</span>
                              <span className="font-mono font-semibold text-slate-900">
                                {cur}
                                {comboSummary.knownTotal.toFixed(0)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between text-slate-600">
                            <span>Combo selling price</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {price != null ? `${cur}${price}` : '—'}
                            </span>
                          </div>
                          {comboSummary.unpriced > 0 && (
                            <p className="text-[10px] text-slate-400 pt-0.5">
                              {comboSummary.unpriced} component
                              {comboSummary.unpriced > 1 ? 's have' : ' has'} no individual price —
                              the full items value can't be shown.
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Modifiers Builder */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Add-ons &amp; Modifiers</span>
                  <button
                    type="button"
                    onClick={() =>
                      setModifiers((prev) => [
                        ...prev,
                        { id: `mod-${Date.now()}`, name: '', price: 50 },
                      ])
                    }
                    className="text-xs font-medium text-slate-900 hover:underline cursor-pointer"
                  >
                    + Add Option
                  </button>
                </div>
                {modifiers.map((m, idx) => (
                  <div key={m.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Option name"
                      value={m.name}
                      onChange={(e) =>
                        setModifiers((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      value={m.price}
                      onChange={(e) =>
                        setModifiers((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) || 0 } : x))
                        )
                      }
                      className="w-20 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setModifiers((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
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

              {saveError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {saveError}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !(editing ? canEditDish : canCreateDish)}
                  className="px-5 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Dish'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Delete Dish Confirmation Modal */}
      <ConfirmDeleteModal
        open={Boolean(deleteDishTarget)}
        title="Delete Menu Dish"
        itemName={deleteDishTarget?.name}
        description={
          deleteDishTarget && combosUsing(deleteDishTarget.id).length > 0
            ? `This product is used inside combo(s): ${combosUsing(deleteDishTarget.id).join(', ')}. Deleting it will make those combos unavailable until they are updated. This cannot be undone.`
            : 'This dish will be permanently removed from your live digital menu and POS billing.'
        }
        confirmLabel={deleteDishTarget && combosUsing(deleteDishTarget.id).length > 0 ? 'Delete Anyway' : 'Delete Dish'}
        deleting={deletingDish}
        onCancel={() => setDeleteDishTarget(null)}
        onConfirm={handleConfirmDeleteDish}
      />

      {/* Inline product creator inside the combo builder */}
      <CreateMenuItemModal
        open={createComponentOpen}
        onClose={() => setCreateComponentOpen(false)}
        categories={categories}
        currency={cur}
        defaultCategory={useCustomCategory ? customCategory : category}
        onCreated={async (item) => {
          // Refresh the menu first so combo price/savings resolve against the
          // newly created product's trusted server-side price.
          await reload();
          setComboItems((prev) =>
            prev.some((c) => c.menuItemId === item.id)
              ? prev
              : [...prev, { menuItemId: item.id, qty: 1 }]
          );
        }}
      />

      {/* Delete Category Confirmation Modal */}
      <ConfirmDeleteModal
        open={Boolean(deleteCategoryTarget)}
        title="Delete Category"
        itemName={deleteCategoryTarget || undefined}
        description={
          deleteCategoryTarget && (categoryCounts.get(deleteCategoryTarget) || 0) > 0
            ? `${categoryCounts.get(deleteCategoryTarget)} dish(es) currently use this category and will be reassigned to another category.`
            : 'This empty category will be permanently removed from your menu list.'
        }
        confirmLabel="Delete Category"
        deleting={deletingCategory}
        onCancel={() => setDeleteCategoryTarget(null)}
        onConfirm={handleConfirmDeleteCategory}
      />

      {/* Bulk Delete Dishes Confirmation Modal */}
      <ConfirmDeleteModal
        open={Boolean(bulkDeleteIds)}
        title="Delete Selected Dishes"
        itemName={`${bulkDeleteIds?.length ?? 0} dish(es)`}
        description="This permanently removes the selected dishes from your live digital menu and POS billing. This cannot be undone."
        confirmLabel="Delete Dishes"
        deleting={deletingDish}
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={handleBulkDeleteDishes}
      />
    </VendorLayout>
  );
}
