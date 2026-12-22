import type { MenuItem } from '../src/shared/types.js';

/**
 * Combo-only components (`availabilityType: 'combo_only'`) are hidden from
 * every public surface — they can only be sold inside a combo's snapshot.
 * Missing field (legacy docs) always means 'common'.
 */
export function isComboOnlyProduct(m: Pick<MenuItem, 'availabilityType'>): boolean {
  return (m.availabilityType || 'common') === 'combo_only';
}

/** Menu items safe to expose on the public storefront / QR menu. */
export function toPublicMenuItems(all: MenuItem[]): MenuItem[] {
  return all.filter((m) => !isComboOnlyProduct(m));
}

export interface PublicComboPart {
  name: string;
  /** Individual price — `null` when the component has no individual price. */
  price: number | null;
  available: boolean;
}

/**
 * Resolve the display info (name/price/availability) for every component
 * referenced by the vendor's public combos. Combo-only components are not in
 * `publicItems`, so the public menu needs this lookup to render "What's
 * included" and compute combo savings — without exposing them as products.
 */
export function buildComboParts(
  allMenuItems: MenuItem[],
  publicItems: MenuItem[]
): Record<string, PublicComboPart> {
  const byId = new Map(allMenuItems.map((m) => [m.id, m]));
  const parts: Record<string, PublicComboPart> = {};
  for (const item of publicItems) {
    if ((item.productType || 'single') !== 'combo') continue;
    for (const comp of item.comboItems || []) {
      if (parts[comp.menuItemId]) continue;
      const component = byId.get(comp.menuItemId);
      if (!component || (component.productType || 'single') === 'combo') continue;
      parts[comp.menuItemId] = {
        name: component.name,
        price: component.price,
        available: component.available !== false,
      };
    }
  }
  return parts;
}
