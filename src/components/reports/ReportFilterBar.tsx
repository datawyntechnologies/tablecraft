import { RotateCcw, Search } from 'lucide-react';
import type { ReportFilterState } from './reportTypes';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS, ORDER_STATUSES, ORDER_STATUS_LABELS, orderTypeLabel } from '../../shared/analytics';
import type { OrderType } from '../../shared/types';

const ORDER_TYPES: OrderType[] = ['dine_in', 'takeaway', 'delivery'];

interface Props {
  filters: ReportFilterState;
  onChange: (f: ReportFilterState) => void;
  /** Which filter groups this report supports. */
  show: {
    orderType?: boolean;
    payment?: boolean;
    status?: boolean;
    search?: boolean;
    searchPlaceholder?: string;
  };
}

const selectCls =
  'px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10';

export function ReportFilterBar({ filters, onChange, show }: Props) {
  const set = <K extends keyof ReportFilterState>(key: K, value: ReportFilterState[K]) =>
    onChange({ ...filters, [key]: value });

  const dirty =
    filters.orderType !== 'all' ||
    filters.payment !== 'all' ||
    filters.status !== 'all' ||
    filters.search.trim() !== '';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {show.orderType && (
        <select
          value={filters.orderType}
          onChange={(e) => set('orderType', e.target.value as ReportFilterState['orderType'])}
          aria-label="Filter by order type"
          className={selectCls}
        >
          <option value="all">All order types</option>
          {ORDER_TYPES.map((t) => (
            <option key={t} value={t}>
              {orderTypeLabel(t)}
            </option>
          ))}
        </select>
      )}

      {show.payment && (
        <select
          value={filters.payment}
          onChange={(e) => set('payment', e.target.value as ReportFilterState['payment'])}
          aria-label="Filter by payment"
          className={selectCls}
        >
          <option value="all">All payments</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Unpaid</option>
          {PAYMENT_MODES.map((m) => (
            <option key={m} value={m}>
              {PAYMENT_MODE_LABELS[m]}
            </option>
          ))}
        </select>
      )}

      {show.status && (
        <select
          value={filters.status}
          onChange={(e) => set('status', e.target.value as ReportFilterState['status'])}
          aria-label="Filter by status"
          className={selectCls}
        >
          <option value="all">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      )}

      {show.search && (
        <div className="relative min-w-[180px] flex-1 sm:flex-none sm:w-56">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => set('search', e.target.value)}
            placeholder={show.searchPlaceholder || 'Search…'}
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
        </div>
      )}

      {dirty && (
        <button
          type="button"
          onClick={() => onChange({ ...EMPTY_FILTERS })}
          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      )}
    </div>
  );
}

const EMPTY_FILTERS: ReportFilterState = {
  orderType: 'all',
  payment: 'all',
  status: 'all',
  search: '',
};
