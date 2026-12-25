import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BarChart3,
  CreditCard,
  FileBarChart,
  Package,
  PieChart,
  Users,
  Clock3,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { Bill, Customer, Order } from '../../shared/types';
import {
  DatePresetKey,
  CustomRangeInput,
  DateRange,
  orderTypeLabel,
  resolveRange,
  ORDER_STATUS_LABELS,
  PAYMENT_MODE_LABELS,
  type BillsReportSummary,
  type CategoryReportRow,
  type HourlyReportRow,
  type OrdersReportSummary,
  type ProductReportRow,
  type ReportListResponse,
  type ReportRowsResponse,
} from '../../shared/analytics';
import { ReportCategoryCard } from '../../components/reports/ReportCategoryCard';
import { ReportFilterBar } from '../../components/reports/ReportFilterBar';
import { ReportSummaryStrip } from '../../components/reports/ReportSummaryStrip';
import { ReportDataTable } from '../../components/reports/ReportDataTable';
import { ReportExportActions } from '../../components/reports/ReportExportActions';
import {
  EMPTY_REPORT_FILTERS,
  type ReportColumn,
  type ReportFilterState,
  type ReportRow,
} from '../../components/reports/reportTypes';

type ReportId =
  | 'sales'
  | 'orders'
  | 'products'
  | 'categories'
  | 'customers'
  | 'payments'
  | 'hourly';

interface Props {
  customers: Customer[];
  currencySymbol: string;
  restaurantName: string;
  canExport: boolean;
}

const REPORTS: { id: ReportId; title: string; description: string; icon: typeof BarChart3 }[] = [
  {
    id: 'sales',
    title: 'Sales Report',
    description: 'Settled bills and collected revenue by day, mode, and order type.',
    icon: Banknote,
  },
  {
    id: 'orders',
    title: 'Order Report',
    description: 'Every order with status, payment state, totals, and timestamps.',
    icon: FileBarChart,
  },
  {
    id: 'products',
    title: 'Product Performance',
    description: 'Best-selling dishes ranked by quantity and revenue.',
    icon: Package,
  },
  {
    id: 'categories',
    title: 'Category Performance',
    description: 'Revenue and volume contribution per menu category.',
    icon: PieChart,
  },
  {
    id: 'customers',
    title: 'Customer Report',
    description: 'Guest profiles, visit counts, and lifetime spend.',
    icon: Users,
  },
  {
    id: 'payments',
    title: 'Payment Report',
    description: 'Settled payment modes — cash, UPI, card, and split totals.',
    icon: CreditCard,
  },
  {
    id: 'hourly',
    title: 'Hourly Performance',
    description: 'Order volume and revenue by date and hour of day.',
    icon: Clock3,
  },
];

/** Report id -> server endpoint. 'customers' stays client-side (CRM docs are
 *  already fully loaded and not range-capped). */
const REPORT_ENDPOINT: Partial<Record<ReportId, string>> = {
  sales: 'bills',
  orders: 'orders',
  products: 'products',
  categories: 'categories',
  payments: 'bills',
  hourly: 'hourly',
};

/** Reports whose rows are fully aggregated server-side (no pagination). */
const AGGREGATE_REPORTS = new Set<ReportId>(['products', 'categories', 'hourly']);

const PAGE_SIZE = 10;

const fmtMoney = (cur: string, v: number, digits = 0) =>
  `${cur}${v.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function statusBadge(status: Order['status']): string {
  switch (status) {
    case 'placed':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'preparing':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'ready':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'completed':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    case 'cancelled':
      return 'bg-red-50 text-red-700 border-red-200';
  }
}

function paymentBadge(paid: boolean): string {
  return paid
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : 'bg-amber-50 text-amber-800 border-amber-200';
}

const badge = (cls: string) =>
  `inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${cls}`;

/** Column key -> API sort field (validated server-side). */
const SORT_FIELD: Record<string, string> = {
  date: 'createdAt',
  order: 'orderNumber',
  bill: 'billNumber',
  customer: 'customerName',
  items: 'items',
  total: 'total',
  status: 'status',
  mode: 'paymentMode',
};

interface ServerData {
  /** Report this payload belongs to — guards against cross-report flashes. */
  for?: ReportId;
  rows: ReportRow[];
  total: number;
  summary: { label: string; value: string | number }[];
  loading: boolean;
  error: string | null;
}

const EMPTY_DATA: ServerData = { rows: [], total: 0, summary: [], loading: false, error: null };

export default function VendorReportsCenter({
  customers,
  currencySymbol,
  restaurantName,
  canExport,
}: Props) {
  const { apiFetch } = useAuth();
  const [active, setActive] = useState<ReportId | null>(null);
  const [preset, setPreset] = useState<DatePresetKey>('30d');
  const [custom, setCustom] = useState<CustomRangeInput>({ from: '', to: '' });
  const [filters, setFilters] = useState<ReportFilterState>(EMPTY_REPORT_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<ReportFilterState>(filters);

  // Server-driven list state (orders / bills endpoints).
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [data, setData] = useState<ServerData>(EMPTY_DATA);
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestSeq = useRef(0);

  const range: DateRange = useMemo(() => resolveRange(preset, custom), [preset, custom]);
  const rangeLabel = range.label;
  const cur = currencySymbol;
  const tz = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    []
  );

  // Debounce filter changes so typing in search doesn't spam the API.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedFilters(filters), 350);
    return () => clearTimeout(t);
  }, [filters]);

  // Reset paging/sorting whenever the report, range, or filters change.
  useEffect(() => {
    setPage(0);
    setSortKey(null);
    setSortDir('desc');
  }, [active, preset, custom.from, custom.to, debouncedFilters]);

  const endpoint = active ? REPORT_ENDPOINT[active] : undefined;
  const isServerReport = Boolean(endpoint);
  const isAggregate = active ? AGGREGATE_REPORTS.has(active) : false;

  const buildParams = (opts?: { exportAll?: boolean }) => {
    const p = new URLSearchParams();
    p.set('from', String(range.fromMs));
    p.set('to', String(range.toMs));
    p.set('tz', tz);
    if (debouncedFilters.orderType !== 'all') p.set('orderType', debouncedFilters.orderType);
    if (debouncedFilters.payment !== 'all') p.set('payment', debouncedFilters.payment);
    if (debouncedFilters.status !== 'all') p.set('status', debouncedFilters.status);
    if (debouncedFilters.search.trim()) p.set('search', debouncedFilters.search.trim());
    if (!opts?.exportAll) {
      if (isAggregate) {
        p.set('page', '1');
        p.set('limit', '5000');
      } else {
        p.set('page', String(page + 1));
        p.set('limit', String(PAGE_SIZE));
        if (sortKey) {
          p.set('sort', sortKey);
          p.set('dir', sortDir);
        }
      }
    } else {
      p.set('export', '1');
    }
    return p;
  };

  // ---- row mappers (domain doc -> ReportRow) ----
  const mapOrderRow = (o: Order): ReportRow => ({
    date: fmtDateTime(o.createdAt),
    order: o.orderNumber,
    customer: o.customerName,
    type: `${orderTypeLabel(o.orderType || (o.tableId ? 'dine_in' : 'takeaway'))}${o.tableNumber ? ` · T${o.tableNumber}` : ''}`,
    items: o.items.reduce((s, i) => s + i.qty, 0),
    total: fmtMoney(cur, o.total, 2),
    _total: o.total,
    payment: o.paymentStatus === 'paid' ? `Paid${o.paymentMode ? ` · ${PAYMENT_MODE_LABELS[o.paymentMode]}` : ''}` : 'Unpaid',
    _paymentStatus: o.paymentStatus,
    status: ORDER_STATUS_LABELS[o.status],
    _status: o.status,
    source: o.source === 'qr' ? 'QR / Online' : 'POS',
  });

  const mapBillRowSales = (b: Bill): ReportRow => ({
    date: fmtDateTime(b.createdAt),
    bill: b.billNumber,
    customer: b.customerName,
    type: orderTypeLabel(b.orderType || 'dine_in'),
    items: b.items.reduce((s, i) => s + i.qty, 0),
    mode: PAYMENT_MODE_LABELS[b.paymentMode] || b.paymentMode,
    total: fmtMoney(cur, b.total, 2),
    _total: b.total,
  });

  const mapBillRowPayments = (b: Bill): ReportRow => ({
    date: fmtDateTime(b.createdAt),
    bill: b.billNumber,
    customer: b.customerName,
    mode: PAYMENT_MODE_LABELS[b.paymentMode] || b.paymentMode,
    gateway: b.paymentGateway || '—',
    total: fmtMoney(cur, b.total, 2),
    _total: b.total,
  });

  const ordersSummary = (s: OrdersReportSummary) => [
    { label: 'Orders', value: String(s.orders) },
    { label: 'Revenue (excl. cancelled)', value: fmtMoney(cur, s.revenue) },
    { label: 'Avg Order Value', value: fmtMoney(cur, s.aov) },
    { label: 'Completed', value: String(s.completed) },
    { label: 'Cancelled', value: String(s.cancelled) },
    { label: 'Unpaid', value: String(s.unpaid) },
  ];

  const billsSummarySales = (s: BillsReportSummary) => [
    { label: 'Settled Revenue', value: fmtMoney(cur, s.revenue) },
    { label: 'Bills', value: String(s.count) },
    { label: 'Avg Bill', value: fmtMoney(cur, s.avgBill) },
    ...Object.entries(s.byMode || {}).map(([m, v]) => ({
      label: PAYMENT_MODE_LABELS[m as keyof typeof PAYMENT_MODE_LABELS] || m,
      value: fmtMoney(cur, v.total),
    })),
  ];

  const billsSummaryPayments = (s: BillsReportSummary) => [
    { label: 'Collected', value: fmtMoney(cur, s.revenue) },
    { label: 'Transactions', value: String(s.count) },
    ...Object.entries(s.byMode || {}).map(([m, v]) => ({
      label: `${PAYMENT_MODE_LABELS[m as keyof typeof PAYMENT_MODE_LABELS] || m} (${v.count})`,
      value: fmtMoney(cur, v.total),
    })),
  ];

  const productsSummary = (rows: ProductReportRow[]) => [
    { label: 'Products Sold', value: String(rows.length) },
    { label: 'Units Sold', value: String(rows.reduce((s, r) => s + r.qty, 0)) },
    { label: 'Total Revenue', value: fmtMoney(cur, rows.reduce((s, r) => s + r.revenue, 0)) },
  ];

  const categoriesSummary = (rows: CategoryReportRow[]) => {
    const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
    return [
      { label: 'Categories', value: String(rows.length) },
      { label: 'Total Revenue', value: fmtMoney(cur, totalRev) },
      { label: 'Top Category', value: rows[0]?.category || '—' },
    ];
  };

  const hourlySummary = (rows: HourlyReportRow[]) => {
    const peak = rows.reduce<HourlyReportRow | undefined>(
      (a, b) => (b.orders > (a?.orders ?? -1) ? b : a),
      undefined
    );
    const peakLabel = peak
      ? `${new Date(`${peak.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${String(peak.hour).padStart(2, '0')}:00–${String((peak.hour + 1) % 24).padStart(2, '0')}:00`
      : '—';
    return [
      { label: 'Order Slots', value: String(rows.length) },
      { label: 'Total Orders', value: String(rows.reduce((s, r) => s + r.orders, 0)) },
      { label: 'Total Revenue', value: fmtMoney(cur, rows.reduce((s, r) => s + r.revenue, 0)) },
      { label: 'Peak Slot', value: peakLabel },
    ];
  };

  // ---- fetch server report ----
  useEffect(() => {
    if (!active || !endpoint) {
      setData(EMPTY_DATA);
      return;
    }
    const seq = ++requestSeq.current;
    setData((d) => ({
      ...d,
      for: active ?? undefined,
      rows: d.for === active ? d.rows : [],
      total: d.for === active ? d.total : 0,
      summary: d.for === active ? d.summary : [],
      loading: true,
      error: null,
    }));

    const apply = (next: ServerData) => {
      if (requestSeq.current !== seq) return; // stale response
      setData(next);
    };

    (async () => {
      try {
        const params = buildParams();
        if (active === 'orders') {
          const res = await apiFetch<ReportListResponse<Order>>(`/api/vendor/reports/orders?${params}`);
          const s = (res.summary || {}) as unknown as OrdersReportSummary;
          apply({
            rows: res.items.map(mapOrderRow),
            total: res.total,
            summary: ordersSummary(s),
            loading: false,
            error: null,
          });
        } else if (active === 'sales' || active === 'payments') {
          const res = await apiFetch<ReportListResponse<Bill>>(`/api/vendor/reports/bills?${params}`);
          const s = (res.summary || {}) as unknown as BillsReportSummary;
          apply({
            rows: res.items.map(active === 'sales' ? mapBillRowSales : mapBillRowPayments),
            total: res.total,
            summary: active === 'sales' ? billsSummarySales(s) : billsSummaryPayments(s),
            loading: false,
            error: null,
          });
        } else if (active === 'products') {
          const res = await apiFetch<ReportRowsResponse<ProductReportRow>>(`/api/vendor/reports/products?${params}`);
          apply({
            rows: res.rows.map((r) => ({
              product: r.name,
              category: r.category,
              qty: r.qty,
              orders: r.orders,
              revenue: fmtMoney(cur, r.revenue),
              _revenue: r.revenue,
              avg: fmtMoney(cur, r.qty ? r.revenue / r.qty : 0, 2),
            })),
            total: res.rows.length,
            summary: productsSummary(res.rows),
            loading: false,
            error: null,
          });
        } else if (active === 'categories') {
          const res = await apiFetch<ReportRowsResponse<CategoryReportRow>>(`/api/vendor/reports/categories?${params}`);
          const totalRev = res.rows.reduce((s, r) => s + r.revenue, 0);
          apply({
            rows: res.rows.map((r) => ({
              category: r.category,
              qty: r.qty,
              orders: r.orders,
              revenue: fmtMoney(cur, r.revenue),
              _revenue: r.revenue,
              share: totalRev > 0 ? `${((r.revenue / totalRev) * 100).toFixed(1)}%` : '—',
            })),
            total: res.rows.length,
            summary: categoriesSummary(res.rows),
            loading: false,
            error: null,
          });
        } else if (active === 'hourly') {
          const res = await apiFetch<ReportRowsResponse<HourlyReportRow>>(`/api/vendor/reports/hourly?${params}`);
          apply({
            rows: res.rows.map((r) => ({
              date: new Date(`${r.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
              hour: `${String(r.hour).padStart(2, '0')}:00–${String((r.hour + 1) % 24).padStart(2, '0')}:00`,
              orders: r.orders,
              revenue: fmtMoney(cur, r.revenue),
              _revenue: r.revenue,
              _sort: `${r.date}${String(r.hour).padStart(2, '0')}`,
            })),
            total: res.rows.length,
            summary: hourlySummary(res.rows),
            loading: false,
            error: null,
          });
        }
      } catch (err) {
        apply({
          rows: [],
          total: 0,
          summary: [],
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to load report.',
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, endpoint, range.fromMs, range.toMs, debouncedFilters, page, sortKey, sortDir, reloadNonce, apiFetch]);

  // ---- customers report stays client-side (CRM collection is complete) ----
  const customerReport = useMemo(() => {
    if (active !== 'customers') return null;
    const q = filters.search.trim().toLowerCase();
    const inRangeCustomers = customers.filter((c) => {
      const last = Date.parse(c.lastVisitAt);
      const created = Date.parse(c.createdAt);
      const activeInRange = (Number.isFinite(last) && last >= range.fromMs && last < range.toMs) ||
        (Number.isFinite(created) && created >= range.fromMs && created < range.toMs);
      return activeInRange;
    });
    const pool = inRangeCustomers;
    const rows: ReportRow[] = [...pool]
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').includes(q) ||
          (c.email || '').toLowerCase().includes(q)
      )
      .sort((a, b) => b.totalSpend - a.totalSpend)
      .map((c) => ({
        customer: c.name,
        phone: c.phone || '—',
        email: c.email || '—',
        visits: c.visitCount,
        spend: fmtMoney(cur, c.totalSpend),
        _spend: c.totalSpend,
        lastVisit: c.lastVisitAt ? fmtDate(c.lastVisitAt) : '—',
        tags: c.tags.length ? c.tags.join(', ') : '—',
      }));
    const totalSpend = pool.reduce((s, c) => s + c.totalSpend, 0);
    return {
      rows,
      total: rows.length,
      summary: [
        { label: 'Customers', value: String(pool.length) },
        { label: 'Combined Spend', value: fmtMoney(cur, totalSpend) },
        { label: 'Avg Spend', value: fmtMoney(cur, pool.length ? totalSpend / pool.length : 0) },
        { label: 'VIPs', value: String(pool.filter((c) => c.tags.includes('VIP')).length) },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, customers, filters.search, range.fromMs, range.toMs, cur]);

  // ---- columns (identical to the previous report definitions) ----
  const columns: ReportColumn[] = useMemo(() => {
    switch (active) {
      case 'sales':
        return [
          { key: 'date', label: 'Date', sortable: true, sortValue: (r) => String(r.date) },
          { key: 'bill', label: 'Bill #', sortable: true },
          { key: 'customer', label: 'Customer', sortable: true },
          { key: 'type', label: 'Type' },
          { key: 'items', label: 'Items', align: 'right', sortable: true },
          { key: 'mode', label: 'Payment Mode' },
          { key: 'total', label: 'Total', align: 'right', sortable: true, sortValue: (r) => Number(r._total ?? 0), csv: (r) => Number(r._total ?? 0) },
        ];
      case 'orders':
        return [
          { key: 'date', label: 'Placed', sortable: true, sortValue: (r) => String(r.date) },
          { key: 'order', label: 'Order #', sortable: true },
          { key: 'customer', label: 'Customer', sortable: true },
          { key: 'type', label: 'Type / Table' },
          { key: 'items', label: 'Items', align: 'right', sortable: true },
          { key: 'total', label: 'Total', align: 'right', sortable: true, sortValue: (r) => Number(r._total ?? 0), csv: (r) => Number(r._total ?? 0) },
          { key: 'payment', label: 'Payment' },
          {
            key: 'status',
            label: 'Status',
            sortable: true,
            sortValue: (r) => String(r._status ?? ''),
            render: (r) => (
              <span className={badge(statusBadge(String(r._status) as Order['status']))}>
                {String(r.status)}
              </span>
            ),
            csv: (r) => String(r.status),
          },
          { key: 'source', label: 'Channel' },
        ];
      case 'products':
        return [
          { key: 'product', label: 'Product', sortable: true },
          { key: 'category', label: 'Category', sortable: true },
          { key: 'qty', label: 'Qty Sold', align: 'right', sortable: true },
          { key: 'orders', label: 'Orders', align: 'right', sortable: true },
          { key: 'avg', label: 'Avg Price', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right', sortable: true, sortValue: (r) => Number(r._revenue ?? 0), csv: (r) => Number(r._revenue ?? 0) },
        ];
      case 'categories':
        return [
          { key: 'category', label: 'Category', sortable: true },
          { key: 'qty', label: 'Items Sold', align: 'right', sortable: true },
          { key: 'orders', label: 'Orders', align: 'right', sortable: true },
          { key: 'share', label: 'Revenue Share' },
          { key: 'revenue', label: 'Revenue', align: 'right', sortable: true, sortValue: (r) => Number(r._revenue ?? 0), csv: (r) => Number(r._revenue ?? 0) },
        ];
      case 'customers':
        return [
          { key: 'customer', label: 'Customer', sortable: true },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email' },
          { key: 'visits', label: 'Visits', align: 'right', sortable: true },
          { key: 'spend', label: 'Total Spend', align: 'right', sortable: true, sortValue: (r) => Number(r._spend ?? 0), csv: (r) => Number(r._spend ?? 0) },
          { key: 'lastVisit', label: 'Last Visit', sortable: true },
          { key: 'tags', label: 'Tags' },
        ];
      case 'payments':
        return [
          { key: 'date', label: 'Date', sortable: true, sortValue: (r) => String(r.date) },
          { key: 'bill', label: 'Bill #', sortable: true },
          { key: 'customer', label: 'Customer', sortable: true },
          { key: 'mode', label: 'Mode', sortable: true },
          { key: 'gateway', label: 'Gateway' },
          { key: 'total', label: 'Amount', align: 'right', sortable: true, sortValue: (r) => Number(r._total ?? 0), csv: (r) => Number(r._total ?? 0) },
        ];
      case 'hourly':
        return [
          { key: 'date', label: 'Date', sortable: true },
          { key: 'hour', label: 'Hour', sortable: true, sortValue: (r) => String(r.hour) },
          { key: 'orders', label: 'Orders', align: 'right', sortable: true },
          { key: 'revenue', label: 'Revenue', align: 'right', sortable: true, sortValue: (r) => Number(r._revenue ?? 0), csv: (r) => Number(r._revenue ?? 0) },
        ];
      default:
        return [];
    }
  }, [active]);

  const reportRows = active === 'customers' ? (customerReport?.rows ?? []) : data.rows;
  const reportTotal = active === 'customers' ? (customerReport?.total ?? 0) : isAggregate ? data.rows.length : data.total;
  const reportSummary = active === 'customers' ? (customerReport?.summary ?? []) : data.summary;
  const reportLoading = isServerReport ? data.loading : false;
  const reportError = isServerReport ? data.error : null;

  // ---- export: list reports fetch every filtered record (not just the page) ----
  const loadAllRows = useMemo(() => {
    if (!active || !endpoint || isAggregate) return undefined;
    return async () => {
      const params = buildParams({ exportAll: true });
      if (active === 'orders') {
        const res = await apiFetch<ReportListResponse<Order>>(`/api/vendor/reports/orders?${params}`);
        return { rows: res.items.map(mapOrderRow), truncated: res.truncated, total: res.total };
      }
      const res = await apiFetch<ReportListResponse<Bill>>(`/api/vendor/reports/bills?${params}`);
      return {
        rows: res.items.map(active === 'sales' ? mapBillRowSales : mapBillRowPayments),
        truncated: res.truncated,
        total: res.total,
      };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, endpoint, isAggregate, range.fromMs, range.toMs, debouncedFilters, tz, cur, apiFetch]);

  const handleSort = (key: string) => {
    const field = SORT_FIELD[key];
    if (!field) return;
    if (sortKey === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(field);
      setSortDir('desc');
    }
    setPage(0);
  };

  const activeMeta = REPORTS.find((r) => r.id === active);

  // ---- Report picker ----
  if (!active || !activeMeta) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950">Report Center</h2>
          <p className="text-sm text-slate-500 mt-1">
            Choose a report to explore sales, orders, products, and payments.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {REPORTS.map((r, i) => (
            <ReportCategoryCard
              key={r.id}
              icon={r.icon}
              title={r.title}
              description={r.description}
              index={i}
              onClick={() => {
                setActive(r.id);
                setFilters(EMPTY_REPORT_FILTERS);
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  const showFilters = {
    sales: { orderType: true, payment: true, search: true, searchPlaceholder: 'Bill # or customer' },
    orders: { orderType: true, payment: true, status: true, search: true, searchPlaceholder: 'Order # or customer' },
    products: { orderType: true, search: true, searchPlaceholder: 'Product or category' },
    categories: { orderType: true, search: true, searchPlaceholder: 'Category name' },
    customers: { search: true, searchPlaceholder: 'Name, phone or email' },
    payments: { orderType: true, payment: true, search: true, searchPlaceholder: 'Bill # or customer' },
    hourly: { orderType: true },
  }[active];

  const isListReport = isServerReport && !isAggregate;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setActive(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer w-fit"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All reports
        </button>
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">{activeMeta.title}</h2>
            <p className="text-sm text-slate-500 mt-0.5">{activeMeta.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['today', '7d', '30d', '90d', 'ytd', 'custom'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    preset === p ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p === 'today' ? 'Today' : p === 'ytd' ? 'YTD' : p === 'custom' ? 'Custom' : p.toUpperCase()}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={custom.from}
                  max={custom.to || undefined}
                  onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                  className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                  aria-label="From date"
                />
                <span className="text-xs text-slate-400">→</span>
                <input
                  type="date"
                  value={custom.to}
                  min={custom.from || undefined}
                  onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                  className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                  aria-label="To date"
                />
              </div>
            )}
            <ReportExportActions
              reportName={activeMeta.title}
              rangeLabel={rangeLabel}
              restaurantName={restaurantName}
              columns={columns}
              rows={reportRows}
              summary={reportSummary}
              canExport={canExport}
              onLoadAll={loadAllRows}
            />
          </div>
        </div>

        <ReportFilterBar filters={filters} onChange={setFilters} show={showFilters} />
      </div>

      {reportError ? (
        <div className="bg-white border border-red-200 rounded-2xl px-5 py-10 text-center">
          <p className="text-sm font-medium text-red-700">{reportError}</p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : reportLoading && reportRows.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-14 text-center">
          <p className="text-sm text-slate-500">Loading report…</p>
        </div>
      ) : (
        <>
          <ReportSummaryStrip items={reportSummary} />
          <ReportDataTable
            columns={columns}
            rows={reportRows}
            title={activeMeta.title}
            pageSize={PAGE_SIZE}
            server={
              isListReport
                ? {
                    total: reportTotal,
                    page,
                    pageSize: PAGE_SIZE,
                    onPage: setPage,
                    sortKey: sortKey ? Object.keys(SORT_FIELD).find((k) => SORT_FIELD[k] === sortKey) ?? null : null,
                    sortDir,
                    onSort: handleSort,
                    loading: reportLoading,
                  }
                : undefined
            }
          />
          <p className="text-[11px] text-slate-400">
            {reportTotal} rows · {rangeLabel} · {restaurantName}
            {reportLoading ? ' · refreshing…' : ''}
          </p>
        </>
      )}
    </div>
  );
}
