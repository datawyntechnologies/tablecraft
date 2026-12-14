/**
 * Money utilities — Phase 1 strategy:
 *  - Historical orders/bills/menuItems keep rupee-number values (API contract).
 *  - New financial records (payments) store integer paise as authoritative.
 *  - All internal NEW calculations should use paise; conversions happen once
 *    at the boundary via these helpers.
 *
 * Rounding policy: Math.round (half-up) to the nearest paise, applied once.
 * All existing values have <= 2 decimal places so toPaise(toRupees(x)) === x
 * round-trips exactly.
 */

/** Rupees (number, <=2dp) -> integer paise. Returns null for non-finite input. */
export function toPaise(rupees: number | null | undefined): number | null {
  if (rupees === null || rupees === undefined) return null;
  const n = Number(rupees);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** Integer paise -> rupees number with exactly <=2dp. */
export function toRupees(paise: number | null | undefined): number | null {
  if (paise === null || paise === undefined) return null;
  const n = Number(paise);
  if (!Number.isFinite(n)) return null;
  return Math.round(n) / 100;
}

/** Sum rupee values safely, returning a 2dp-rounded rupee number. */
export function sumRupees(values: Array<number | null | undefined>): number {
  const paise = values.reduce<number>((s, v) => s + (toPaise(v) ?? 0), 0);
  return toRupees(paise) ?? 0;
}

/** Multiply rupees by a factor safely (e.g. tax percentage / 100). */
export function mulRupees(rupees: number, factor: number): number {
  return toRupees(Math.round((toPaise(rupees) ?? 0) * factor)) ?? 0;
}
