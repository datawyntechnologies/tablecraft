import type { ReactNode } from 'react';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  /** When true the header is clickable for sorting. */
  sortable?: boolean;
  /** Optional cell renderer for badges/custom content. */
  render?: (row: ReportRow) => ReactNode;
  /** Value used for CSV export (defaults to row[key]). */
  csv?: (row: ReportRow) => string | number;
  /** Value used for sorting (defaults to row[key]). */
  sortValue?: (row: ReportRow) => string | number;
}

export type ReportRow = Record<string, string | number | null | undefined>;

export interface ReportSummaryItem {
  label: string;
  value: string | number;
}

export interface ReportFilterState {
  orderType: 'all' | 'dine_in' | 'takeaway' | 'delivery';
  payment: 'all' | 'paid' | 'unpaid' | 'cash' | 'upi' | 'card' | 'split';
  status: 'all' | 'placed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  search: string;
}

export const EMPTY_REPORT_FILTERS: ReportFilterState = {
  orderType: 'all',
  payment: 'all',
  status: 'all',
  search: '',
};

export function reportMatchesSearch(row: ReportRow, haystacks: (string | undefined)[], q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return haystacks.some((h) => h && h.toLowerCase().includes(needle));
}
