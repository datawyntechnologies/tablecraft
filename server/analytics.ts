import type { PipelineStage } from 'mongoose';
import { BillModel, CustomerModel, OrderModel } from './models.js';

// =========================================================================
// SERVER-SIDE ANALYTICS & REPORTS AGGREGATION
// =========================================================================
// All queries are scoped by vendorId and use MongoDB aggregation pipelines so
// the API never ships whole collections to the client. `createdAt` is stored
// as an ISO-8601 UTC string; lexicographic range matching is chronological.
//
// Revenue formula (preserved from the previous client-side implementation):
//   revenue = SUM(orders.total) WHERE status != 'cancelled'
// "Total orders" KPI = count of non-cancelled orders. Payment-mode
// distribution is computed from BILLS only (settled receipts), so orders and
// bills are never summed together.
// =========================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AggDoc = Record<string, any>;

const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 3660; // ~10 years
const EXPORT_LIMIT = 10_000;
const REPORT_PAGE_MAX = 100;

// ---- Expression helpers (shared by pipelines) ----

/** Effective order type: orderType, else dine_in when tableId present, else takeaway. */
const ORDER_TYPE_EXPR = {
  $ifNull: [
    '$orderType',
    {
      $cond: [
        { $gt: [{ $strLenCP: { $ifNull: ['$tableId', ''] } }, 0] },
        'dine_in',
        'takeaway',
      ],
    },
  ],
};

/** Product grouping key: menuItemId when present, else a name sentinel. */
const ITEM_KEY_EXPR = {
  $cond: [
    { $gt: [{ $strLenCP: { $ifNull: ['$items.menuItemId', ''] } }, 0] },
    '$items.menuItemId',
    { $concat: ['~name:', { $ifNull: ['$items.name', ''] }] },
  ],
};

/** Category name via menuItems lookup (missing item -> 'Other'). */
const CATEGORY_EXPR = { $ifNull: [{ $arrayElemAt: ['$mi.category', 0] }, 'Other'] };

const NON_CANCELLED = { status: { $ne: 'cancelled' } };

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validTimeZone(tz: unknown): string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export interface ParsedRange {
  fromMs: number;
  toMs: number;
  fromIso: string;
  toIso: string;
}

/** Accepts epoch-ms (number or numeric string) or ISO strings. `to` is exclusive. */
export function parseRange(from: unknown, to: unknown): ParsedRange | null {
  const toMsRaw = typeof to === 'number' ? to : typeof to === 'string' && /^\d+$/.test(to) ? Number(to) : Date.parse(to as string);
  const fromMsRaw = typeof from === 'number' ? from : typeof from === 'string' && /^\d+$/.test(from) ? Number(from) : Date.parse(from as string);
  if (!Number.isFinite(fromMsRaw) || !Number.isFinite(toMsRaw)) return null;
  const fromMs = Math.floor(fromMsRaw);
  const toMs = Math.floor(toMsRaw);
  if (fromMs >= toMs) return null;
  if ((toMs - fromMs) / DAY_MS > MAX_RANGE_DAYS) return null;
  return {
    fromMs,
    toMs,
    fromIso: new Date(fromMs).toISOString(),
    toIso: new Date(toMs).toISOString(),
  };
}

// =========================================================================
// TIMEzone-AWARE BUCKETING (mirrors src/shared/analytics.ts bucketizeOrders)
// =========================================================================

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

interface LocalDateParts {
  y: number;
  m: number; // 1-12
  d: number;
}

const tzFormatters = new Map<string, Intl.DateTimeFormat>();
function tzFormatter(tz: string): Intl.DateTimeFormat {
  let f = tzFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    tzFormatters.set(tz, f);
  }
  return f;
}

/** Calendar date + hour of an instant in the given IANA timezone. */
export function localParts(ms: number, tz: string): LocalDateParts & { hour: number } {
  const parts = tzFormatter(tz).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), hour: get('hour') };
}

/** 'YYYY-MM-DD' local date key for an instant in tz. */
function localDayKey(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function dayKeyToDate(key: string): LocalDateParts {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

function mondayOf(parts: LocalDateParts): LocalDateParts {
  // Weekday of a pure calendar date is timezone-independent.
  const dow = new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay(); // 0=Sun
  const back = (dow + 6) % 7; // days since Monday
  const dt = new Date(Date.UTC(parts.y, parts.m - 1, parts.d - back));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

type Granularity = 'day' | 'week' | 'month';

export function chooseGranularity(spanDays: number): Granularity {
  if (spanDays <= 45) return 'day';
  if (spanDays <= 180) return 'week';
  return 'month';
}

function bucketKeyOfDay(dayKey: string, g: Granularity): string {
  const p = dayKeyToDate(dayKey);
  if (g === 'day') return dayKey;
  if (g === 'week') {
    const mon = mondayOf(p);
    return `${mon.y}-${String(mon.m).padStart(2, '0')}-${String(mon.d).padStart(2, '0')}`;
  }
  return `${p.y}-${String(p.m).padStart(2, '0')}`;
}

function bucketLabel(bucketKey: string, g: Granularity): string {
  if (g === 'month') {
    const [y, m] = bucketKey.split('-').map(Number);
    return `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}`;
  }
  const p = dayKeyToDate(bucketKey);
  const label = `${p.d} ${MONTH_SHORT[p.m - 1]}`;
  return g === 'week' ? `Wk ${label}` : label;
}

interface DailyPoint {
  day: string;
  revenue: number;
  orders: number;
}

export interface SeriesPoint {
  label: string;
  revenue: number;
  orders: number;
}

/**
 * Fold per-day aggregates into week/month buckets and emit a continuous
 * series from the range's first bucket through the last bucket containing
 * activity — identical semantics to the previous client-side bucketizer.
 */
export function buildSeries(
  daily: DailyPoint[],
  range: ParsedRange,
  granularity: Granularity,
  tz: string
): SeriesPoint[] {
  const g = granularity;
  const acc = new Map<string, { revenue: number; orders: number }>();
  let maxBucket = '';
  for (const d of daily) {
    const bk = bucketKeyOfDay(d.day, g);
    const cur = acc.get(bk) || { revenue: 0, orders: 0 };
    cur.revenue += d.revenue || 0;
    cur.orders += d.orders || 0;
    acc.set(bk, cur);
    if (bk > maxBucket) maxBucket = bk;
  }

  // First bucket = bucket containing range.fromMs in tz.
  const fromParts = localParts(range.fromMs, tz);
  const fromDayKey = `${fromParts.y}-${String(fromParts.m).padStart(2, '0')}-${String(fromParts.d).padStart(2, '0')}`;
  const firstBucket = bucketKeyOfDay(fromDayKey, g);
  // With no activity the legacy chart emitted a single zero point at range start.
  const lastBucket = maxBucket === '' ? firstBucket : maxBucket;

  const points: SeriesPoint[] = [];
  if (g === 'month') {
    let [y, m] = firstBucket.split('-').map(Number);
    const [ly, lm] = lastBucket.split('-').map(Number);
    while ((y < ly || (y === ly && m <= lm)) && points.length <= 400) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const hit = acc.get(key);
      points.push({
        label: bucketLabel(key, g),
        revenue: Number((hit?.revenue ?? 0).toFixed(2)),
        orders: hit?.orders ?? 0,
      });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return points;
  }

  // day / week: iterate bucket-start dates (day step or 7-day step) from the
  // first bucket start through the last bucket start.
  const startParts = g === 'week' ? mondayOf(dayKeyToDate(firstBucket)) : dayKeyToDate(firstBucket);
  const endParts = g === 'week' ? mondayOf(dayKeyToDate(lastBucket)) : dayKeyToDate(lastBucket);
  const startUtc = Date.UTC(startParts.y, startParts.m - 1, startParts.d);
  const endUtc = Date.UTC(endParts.y, endParts.m - 1, endParts.d);
  const step = g === 'week' ? 7 * DAY_MS : DAY_MS;
  for (let t = startUtc; t <= endUtc && points.length <= 400; t += step) {
    const dt = new Date(t);
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    const hit = acc.get(key);
    points.push({
      label: bucketLabel(key, g),
      revenue: Number((hit?.revenue ?? 0).toFixed(2)),
      orders: hit?.orders ?? 0,
    });
  }
  return points;
}

// =========================================================================
// ANALYTICS
// =========================================================================

export interface VendorAnalyticsResult {
  range: { from: number; to: number; interval: Granularity; tz: string };
  current: {
    revenue: number;
    orders: number;
    aov: number;
    completed: number;
    pending: number;
    cancelled: number;
    series: SeriesPoint[];
    orderTypes: Record<'dine_in' | 'takeaway' | 'delivery', number>;
    statuses: Record<string, number>;
    paymentModes: Record<string, { count: number; total: number }>;
    topProducts: { name: string; qty: number; revenue: number }[];
    categories: { category: string; qty: number; revenue: number; orders: number }[];
    peakHours: { hour: number; orders: number; revenue: number }[];
    customers: {
      total: number;
      activeInRange: number;
      newInRange: number;
      returning: number;
      vip: number;
    };
  };
  previous?: {
    revenue: number;
    orders: number;
    aov: number;
    completed: number;
    pending: number;
    cancelled: number;
    series: SeriesPoint[];
  };
}

export type FacetName =
  | 'byStatus'
  | 'byType'
  | 'daily'
  | 'byHour'
  | 'topProducts'
  | 'catsQty'
  | 'catsOrds';

function orderFacets(tz: string, names: FacetName[]): Record<string, PipelineStage[]> {
  const all: Record<FacetName, PipelineStage[]> = {
    byStatus: [
      {
        $group: {
          _id: '$status',
          n: { $sum: 1 },
          rev: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, { $ifNull: ['$total', 0] }] } },
        },
      },
    ],
    byType: [
      { $match: NON_CANCELLED },
      { $group: { _id: ORDER_TYPE_EXPR, n: { $sum: 1 } } },
    ],
    daily: [
      { $match: NON_CANCELLED },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$_d', timezone: tz } },
          revenue: { $sum: { $ifNull: ['$total', 0] } },
          orders: { $sum: 1 },
        },
      },
    ],
    byHour: [
      { $match: NON_CANCELLED },
      { $addFields: { _p: { $dateToParts: { date: '$_d', timezone: tz } } } },
      { $group: { _id: '$_p.hour', orders: { $sum: 1 }, revenue: { $sum: { $ifNull: ['$total', 0] } } } },
    ],
    topProducts: [
      { $match: NON_CANCELLED },
      { $unwind: '$items' },
      {
        $group: {
          _id: { $ifNull: ['$items.name', ''] },
          qty: { $sum: { $ifNull: ['$items.qty', 0] } },
          revenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } },
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: 8 },
      { $project: { _id: 0, name: '$_id', qty: 1, revenue: 1 } },
    ],
    catsQty: [
      { $match: NON_CANCELLED },
      { $unwind: '$items' },
      {
        $group: {
          _id: ITEM_KEY_EXPR,
          qty: { $sum: { $ifNull: ['$items.qty', 0] } },
          revenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } },
        },
      },
      { $addFields: { mk: '$_id' } },
      { $lookup: { from: 'menuItems', localField: 'mk', foreignField: '_id', as: 'mi' } },
      { $addFields: { cat: CATEGORY_EXPR } },
      { $group: { _id: '$cat', qty: { $sum: '$qty' }, revenue: { $sum: '$revenue' } } },
    ],
    catsOrds: [
      { $match: NON_CANCELLED },
      { $unwind: '$items' },
      { $group: { _id: { iid: ITEM_KEY_EXPR, oid: '$_id' } } },
      { $addFields: { mk: '$_id.iid' } },
      { $lookup: { from: 'menuItems', localField: 'mk', foreignField: '_id', as: 'mi' } },
      { $addFields: { cat: CATEGORY_EXPR } },
      { $group: { _id: { cat: '$cat', oid: '$_id.oid' } } },
      { $group: { _id: '$_id.cat', orders: { $sum: 1 } } },
    ],
  };
  const out: Record<string, PipelineStage[]> = {};
  for (const n of names) out[n] = all[n];
  return out;
}

/** Pipeline assembly extracted for explain()/ops inspection. */
export function orderAnalyticsPipeline(
  vendorId: string,
  range: ParsedRange,
  tz: string,
  names: FacetName[]
): PipelineStage[] {
  const facets = orderFacets(tz, names);
  return [
    { $match: { vendorId, createdAt: { $gte: range.fromIso, $lt: range.toIso } } },
    { $addFields: { _d: { $dateFromString: { dateString: '$createdAt' } } } },
    { $facet: facets } as unknown as PipelineStage,
  ];
}

async function aggregateOrdersRange(
  vendorId: string,
  range: ParsedRange,
  tz: string,
  names: FacetName[]
): Promise<Record<string, AggDoc[]>> {
  const [res] = await OrderModel.aggregate(orderAnalyticsPipeline(vendorId, range, tz, names)).allowDiskUse(true);
  return (res || {}) as Record<string, AggDoc[]>;
}

function statusCounts(byStatus: AggDoc[] | undefined): {
  statuses: Record<string, number>;
  revenue: number;
  orders: number;
  completed: number;
  pending: number;
  cancelled: number;
} {
  const statuses: Record<string, number> = {};
  let revenue = 0;
  let orders = 0;
  let completed = 0;
  let pending = 0;
  let cancelled = 0;
  for (const g of byStatus || []) {
    const s = String(g._id ?? '');
    const n = Number(g.n) || 0;
    statuses[s] = (statuses[s] || 0) + n;
    orders += s === 'cancelled' ? 0 : n;
    revenue += Number(g.rev) || 0;
    if (s === 'completed') completed += n;
    if (s === 'placed' || s === 'preparing' || s === 'ready') pending += n;
    if (s === 'cancelled') cancelled += n;
  }
  return { statuses, revenue: Number(revenue.toFixed(2)), orders, completed, pending, cancelled };
}

async function paymentModesFor(vendorId: string, range: ParsedRange): Promise<Record<string, { count: number; total: number }>> {
  const rows = await BillModel.aggregate([
    { $match: { vendorId, createdAt: { $gte: range.fromIso, $lt: range.toIso } } },
    { $group: { _id: '$paymentMode', count: { $sum: 1 }, total: { $sum: { $ifNull: ['$total', 0] } } } },
  ]);
  const out: Record<string, { count: number; total: number }> = {};
  for (const r of rows as AggDoc[]) {
    const mode = String(r._id ?? 'unknown');
    out[mode] = { count: Number(r.count) || 0, total: Number(r.total) || 0 };
  }
  return out;
}

async function customerInsights(vendorId: string, range: ParsedRange) {
  const activeCond = {
    $or: [
      { lastVisitAt: { $gte: range.fromIso, $lt: range.toIso } },
      { createdAt: { $gte: range.fromIso, $lt: range.toIso } },
    ],
  };
  const [res] = await CustomerModel.aggregate([
    { $match: { vendorId } },
    {
      $facet: {
        total: [{ $count: 'n' }],
        active: [{ $match: activeCond }, { $count: 'n' }],
        neu: [{ $match: { createdAt: { $gte: range.fromIso, $lt: range.toIso } } }, { $count: 'n' }],
        returning: [{ $match: { ...activeCond, visitCount: { $gt: 1 } } }, { $count: 'n' }],
        vip: [{ $match: { tags: 'VIP' } }, { $count: 'n' }],
      },
    },
  ]);
  const pick = (arr: AggDoc[] | undefined) => Number(arr?.[0]?.n) || 0;
  const f = (res || {}) as Record<string, AggDoc[]>;
  return {
    total: pick(f.total),
    activeInRange: pick(f.active),
    newInRange: pick(f.neu),
    returning: pick(f.returning),
    vip: pick(f.vip),
  };
}

export async function getVendorAnalytics(
  vendorId: string,
  range: ParsedRange,
  tzRaw: unknown,
  compare: boolean
): Promise<VendorAnalyticsResult> {
  const tz = validTimeZone(tzRaw);
  const spanDays = (range.toMs - range.fromMs) / DAY_MS;
  const interval = chooseGranularity(spanDays);

  const prevRange: ParsedRange = {
    fromMs: range.fromMs - (range.toMs - range.fromMs),
    toMs: range.fromMs,
    fromIso: new Date(range.fromMs - (range.toMs - range.fromMs)).toISOString(),
    toIso: range.fromIso,
  };

  const allParts: FacetName[] = ['byStatus', 'byType', 'daily', 'byHour', 'topProducts', 'catsQty', 'catsOrds'];
  const prevParts: FacetName[] = ['byStatus', 'daily'];

  const [cur, prev, paymentModes, customers] = await Promise.all([
    aggregateOrdersRange(vendorId, range, tz, allParts),
    compare ? aggregateOrdersRange(vendorId, prevRange, tz, prevParts) : Promise.resolve(null),
    paymentModesFor(vendorId, range),
    customerInsights(vendorId, range),
  ]);

  const curStatus = statusCounts(cur.byStatus);
  const orderTypes: Record<'dine_in' | 'takeaway' | 'delivery', number> = { dine_in: 0, takeaway: 0, delivery: 0 };
  for (const g of cur.byType || []) {
    const t = String(g._id ?? '');
    if (t === 'dine_in' || t === 'takeaway' || t === 'delivery') orderTypes[t] = Number(g.n) || 0;
  }

  const catsQty = new Map<string, { qty: number; revenue: number }>();
  for (const g of cur.catsQty || []) {
    catsQty.set(String(g._id ?? 'Other'), { qty: Number(g.qty) || 0, revenue: Number(g.revenue) || 0 });
  }
  const catsOrds = new Map<string, number>();
  for (const g of cur.catsOrds || []) {
    catsOrds.set(String(g._id ?? 'Other'), Number(g.orders) || 0);
  }
  const categories = Array.from(catsQty.entries())
    .map(([category, v]) => ({
      category,
      qty: v.qty,
      revenue: Number(v.revenue.toFixed(2)),
      orders: catsOrds.get(category) || 0,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  const daily: DailyPoint[] = (cur.daily || []).map((d) => ({
    day: String(d._id ?? ''),
    revenue: Number(d.revenue) || 0,
    orders: Number(d.orders) || 0,
  }));

  const result: VendorAnalyticsResult = {
    range: { from: range.fromMs, to: range.toMs, interval, tz },
    current: {
      revenue: curStatus.revenue,
      orders: curStatus.orders,
      aov: curStatus.orders > 0 ? Number((curStatus.revenue / curStatus.orders).toFixed(2)) : 0,
      completed: curStatus.completed,
      pending: curStatus.pending,
      cancelled: curStatus.cancelled,
      series: buildSeries(daily, range, interval, tz),
      orderTypes,
      statuses: curStatus.statuses,
      paymentModes,
      topProducts: (cur.topProducts || []).map((p) => ({
        name: String(p.name ?? ''),
        qty: Number(p.qty) || 0,
        revenue: Number(p.revenue) || 0,
      })),
      categories,
      peakHours: (cur.byHour || [])
        .map((h) => ({ hour: Number(h._id) || 0, orders: Number(h.orders) || 0, revenue: Number(h.revenue) || 0 }))
        .sort((a, b) => a.hour - b.hour),
      customers,
    },
  };

  if (prev) {
    const p = statusCounts(prev.byStatus);
    const pDaily: DailyPoint[] = (prev.daily || []).map((d) => ({
      day: String(d._id ?? ''),
      revenue: Number(d.revenue) || 0,
      orders: Number(d.orders) || 0,
    }));
    result.previous = {
      revenue: p.revenue,
      orders: p.orders,
      aov: p.orders > 0 ? Number((p.revenue / p.orders).toFixed(2)) : 0,
      completed: p.completed,
      pending: p.pending,
      cancelled: p.cancelled,
      series: buildSeries(pDaily, prevRange, interval, tz),
    };
  }

  return result;
}

// =========================================================================
// REPORTS — paginated lists + aggregate datasets
// =========================================================================

export interface ReportQuery {
  range: ParsedRange;
  search?: string;
  status?: string;
  payment?: string;
  orderType?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  page: number;
  limit: number;
  exportAll: boolean;
  tz: string;
}

const ORDER_STATUSES = new Set(['placed', 'preparing', 'ready', 'completed', 'cancelled']);
const PAYMENT_FILTERS = new Set(['paid', 'unpaid', 'cash', 'upi', 'card', 'split']);
const ORDER_TYPES = new Set(['dine_in', 'takeaway', 'delivery']);

export function parseReportQuery(q: Record<string, unknown>): ReportQuery | { error: string } {
  const range = parseRange(q.from, q.to);
  if (!range) return { error: 'A valid date range (from < to, max ~10 years) is required.' };

  const intParam = (v: unknown, dflt: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : dflt;
  };
  const page = intParam(q.page, 1, 100000);
  const limit = intParam(q.limit, 25, REPORT_PAGE_MAX);

  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : '';
  const status = typeof q.status === 'string' && ORDER_STATUSES.has(q.status) ? q.status : undefined;
  const payment = typeof q.payment === 'string' && PAYMENT_FILTERS.has(q.payment) ? q.payment : undefined;
  const orderType = typeof q.orderType === 'string' && ORDER_TYPES.has(q.orderType) ? q.orderType : undefined;
  const sort = typeof q.sort === 'string' ? q.sort : undefined;
  const dir = q.dir === 'asc' ? 'asc' : 'desc';
  const exportAll = q.export === '1' || q.export === 'true';

  return {
    range,
    search: search || undefined,
    status,
    payment,
    orderType,
    sort,
    dir,
    page,
    limit,
    exportAll,
    tz: validTimeZone(q.tz),
  };
}

function applyPaymentFilter(match: AggDoc, field: 'paymentStatus' | 'paymentMode', payment?: string) {
  if (!payment) return;
  if (payment === 'paid') match[field] = 'paid';
  else if (payment === 'unpaid') match[field] = { $ne: 'paid' };
  else match[field] = payment;
}

function applySearch(match: AggDoc, fields: string[], search?: string) {
  if (!search) return;
  const rx = new RegExp(escapeRegex(search), 'i');
  match.$or = fields.map((f) => ({ [f]: rx }));
}

const ORDER_SORTABLE: Record<string, string> = {
  createdAt: 'createdAt',
  orderNumber: 'orderNumber',
  customerName: 'customerName',
  items: 'itemCount',
  total: 'total',
  status: 'status',
};

const BILL_SORTABLE: Record<string, string> = {
  createdAt: 'createdAt',
  billNumber: 'billNumber',
  customerName: 'customerName',
  items: 'itemCount',
  total: 'total',
  paymentMode: 'paymentMode',
};

/** Paginated orders report. Returns domain-shaped docs (_id -> id). */
export async function queryOrdersReport(
  vendorId: string,
  q: ReportQuery
): Promise<{ items: AggDoc[]; total: number; summary: AggDoc }> {
  const match: AggDoc = {
    vendorId,
    createdAt: { $gte: q.range.fromIso, $lt: q.range.toIso },
  };
  if (q.status) match.status = q.status;
  if (q.orderType) match.$expr = { $eq: [ORDER_TYPE_EXPR, q.orderType] };
  if (q.payment === 'paid') match.paymentStatus = 'paid';
  else if (q.payment === 'unpaid') match.paymentStatus = { $ne: 'paid' };
  else if (q.payment) match.paymentMode = q.payment;
  applySearch(match, ['orderNumber', 'customerName', 'customerPhone'], q.search);

  const sortField = ORDER_SORTABLE[q.sort || ''] || 'createdAt';
  const sortDir = q.dir === 'asc' ? 1 : -1;
  const skip = q.exportAll ? 0 : (q.page - 1) * q.limit;
  const limit = q.exportAll ? EXPORT_LIMIT : q.limit;

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        page: [
          { $addFields: { itemCount: { $sum: { $ifNull: ['$items.qty', 0] } } } },
          { $sort: { [sortField]: sortDir, _id: -1 } },
          { $skip: skip },
          { $limit: limit },
          { $project: { itemCount: 0 } },
        ],
        stats: [
          {
            $group: {
              _id: '$status',
              n: { $sum: 1 },
              rev: {
                $sum: {
                  $cond: [{ $eq: ['$status', 'cancelled'] }, 0, { $ifNull: ['$total', 0] }],
                },
              },
              unpaid: {
                $sum: {
                  $cond: [
                    { $and: [{ $ne: ['$status', 'cancelled'] }, { $ne: ['$paymentStatus', 'paid'] }] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          {
            $group: {
              _id: null,
              orders: { $sum: '$n' },
              validOrders: { $sum: { $cond: [{ $ne: ['$_id', 'cancelled'] }, '$n', 0] } },
              revenue: { $sum: '$rev' },
              completed: { $sum: { $cond: [{ $eq: ['$_id', 'completed'] }, '$n', 0] } },
              cancelled: { $sum: { $cond: [{ $eq: ['$_id', 'cancelled'] }, '$n', 0] } },
              unpaid: { $sum: '$unpaid' },
            },
          },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ];

  const [res] = await OrderModel.aggregate(pipeline).allowDiskUse(true);
  const f = (res || {}) as Record<string, AggDoc[]>;
  const items = (f.page || []).map((d) => {
    const { _id, ...rest } = d;
    return { ...rest, id: _id };
  });
  const s = f.stats?.[0] || {};
  const orders = Number(s.orders) || 0;
  const validOrders = Number(s.validOrders) || 0;
  const revenue = Number(s.revenue) || 0;
  return {
    items,
    total: Number(f.total?.[0]?.n) || 0,
    summary: {
      orders,
      revenue: Number(revenue.toFixed(2)),
      aov: validOrders > 0 ? Number((revenue / validOrders).toFixed(2)) : 0,
      completed: Number(s.completed) || 0,
      cancelled: Number(s.cancelled) || 0,
      unpaid: Number(s.unpaid) || 0,
    },
  };
}

/** Paginated bills report (sales + payments reports share this). */
export async function queryBillsReport(
  vendorId: string,
  q: ReportQuery
): Promise<{ items: AggDoc[]; total: number; summary: AggDoc }> {
  const match: AggDoc = {
    vendorId,
    createdAt: { $gte: q.range.fromIso, $lt: q.range.toIso },
  };
  // Bills are settled receipts: paid/unpaid filters are pass-through (same as
  // the previous client implementation); mode filters apply to paymentMode.
  if (q.payment && q.payment !== 'paid' && q.payment !== 'unpaid') {
    match.paymentMode = q.payment;
  }
  if (q.orderType) match.$expr = { $eq: [{ $ifNull: ['$orderType', 'dine_in'] }, q.orderType] };
  applySearch(match, ['billNumber', 'customerName', 'customerPhone'], q.search);

  const sortField = BILL_SORTABLE[q.sort || ''] || 'createdAt';
  const sortDir = q.dir === 'asc' ? 1 : -1;
  const skip = q.exportAll ? 0 : (q.page - 1) * q.limit;
  const limit = q.exportAll ? EXPORT_LIMIT : q.limit;

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        page: [
          { $addFields: { itemCount: { $sum: { $ifNull: ['$items.qty', 0] } } } },
          { $sort: { [sortField]: sortDir, _id: -1 } },
          { $skip: skip },
          { $limit: limit },
          { $project: { itemCount: 0 } },
        ],
        stats: [
          {
            $group: {
              _id: '$paymentMode',
              n: { $sum: 1 },
              total: { $sum: { $ifNull: ['$total', 0] } },
            },
          },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ];

  const [res] = await BillModel.aggregate(pipeline).allowDiskUse(true);
  const f = (res || {}) as Record<string, AggDoc[]>;
  const items = (f.page || []).map((d) => {
    const { _id, ...rest } = d;
    return { ...rest, id: _id };
  });
  const byMode: Record<string, { count: number; total: number }> = {};
  let revenue = 0;
  let count = 0;
  for (const g of f.stats || []) {
    const mode = String(g._id ?? 'unknown');
    const n = Number(g.n) || 0;
    const t = Number(g.total) || 0;
    byMode[mode] = { count: n, total: t };
    count += n;
    revenue += t;
  }
  return {
    items,
    total: Number(f.total?.[0]?.n) || 0,
    summary: {
      count,
      revenue: Number(revenue.toFixed(2)),
      avgBill: count > 0 ? Number((revenue / count).toFixed(2)) : 0,
      byMode,
    },
  };
}

export interface ProductReportRow {
  key: string;
  name: string;
  category: string;
  qty: number;
  revenue: number;
  orders: number;
}

export async function queryProductsReport(
  vendorId: string,
  q: ReportQuery
): Promise<ProductReportRow[]> {
  const match: AggDoc = {
    vendorId,
    createdAt: { $gte: q.range.fromIso, $lt: q.range.toIso },
    status: { $ne: 'cancelled' },
  };
  if (q.orderType) match.$expr = { $eq: [ORDER_TYPE_EXPR, q.orderType] };

  const pipeline: PipelineStage[] = [
    { $match: match },
    { $unwind: '$items' },
    {
      $group: {
        _id: { iid: ITEM_KEY_EXPR, oid: '$_id' },
        name: { $first: '$items.name' },
        qty: { $sum: { $ifNull: ['$items.qty', 0] } },
        revenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } },
      },
    },
    {
      $group: {
        _id: '$_id.iid',
        name: { $first: '$name' },
        qty: { $sum: '$qty' },
        revenue: { $sum: '$revenue' },
        orders: { $sum: 1 },
      },
    },
    { $addFields: { mk: '$_id' } },
    { $lookup: { from: 'menuItems', localField: 'mk', foreignField: '_id', as: 'mi' } },
    {
      $project: {
        _id: 0,
        key: '$_id',
        name: 1,
        qty: 1,
        revenue: 1,
        orders: 1,
        category: CATEGORY_EXPR,
      },
    },
  ];
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    pipeline.push({ $match: { $or: [{ name: rx }, { category: rx }] } } as PipelineStage);
  }
  pipeline.push({ $sort: { revenue: -1 } } as PipelineStage, { $limit: 5000 } as PipelineStage);

  const rows = (await OrderModel.aggregate(pipeline).allowDiskUse(true)) as AggDoc[];
  return rows.map((r) => ({
    key: String(r.key ?? ''),
    name: String(r.name ?? ''),
    category: String(r.category ?? 'Other'),
    qty: Number(r.qty) || 0,
    revenue: Number(r.revenue) || 0,
    orders: Number(r.orders) || 0,
  }));
}

export interface CategoryReportRow {
  category: string;
  qty: number;
  revenue: number;
  orders: number;
}

export async function queryCategoriesReport(
  vendorId: string,
  q: ReportQuery
): Promise<CategoryReportRow[]> {
  const match: AggDoc = {
    vendorId,
    createdAt: { $gte: q.range.fromIso, $lt: q.range.toIso },
    status: { $ne: 'cancelled' },
  };
  if (q.orderType) match.$expr = { $eq: [ORDER_TYPE_EXPR, q.orderType] };

  const pipeline: PipelineStage[] = [
    { $match: match },
    { $unwind: '$items' },
    {
      $facet: {
        qtyrev: [
          { $group: { _id: ITEM_KEY_EXPR, qty: { $sum: { $ifNull: ['$items.qty', 0] } }, revenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } } } },
          { $addFields: { mk: '$_id' } },
          { $lookup: { from: 'menuItems', localField: 'mk', foreignField: '_id', as: 'mi' } },
          { $addFields: { cat: CATEGORY_EXPR } },
          { $group: { _id: '$cat', qty: { $sum: '$qty' }, revenue: { $sum: '$revenue' } } },
        ],
        ords: [
          { $group: { _id: { iid: ITEM_KEY_EXPR, oid: '$_id' } } },
          { $addFields: { mk: '$_id.iid' } },
          { $lookup: { from: 'menuItems', localField: 'mk', foreignField: '_id', as: 'mi' } },
          { $addFields: { cat: CATEGORY_EXPR } },
          { $group: { _id: { cat: '$cat', oid: '$_id.oid' } } },
          { $group: { _id: '$_id.cat', orders: { $sum: 1 } } },
        ],
      },
    },
  ];

  const [res] = await OrderModel.aggregate(pipeline).allowDiskUse(true);
  const f = (res || {}) as Record<string, AggDoc[]>;
  const qtyMap = new Map<string, { qty: number; revenue: number }>();
  for (const g of f.qtyrev || []) {
    qtyMap.set(String(g._id ?? 'Other'), { qty: Number(g.qty) || 0, revenue: Number(g.revenue) || 0 });
  }
  const ordMap = new Map<string, number>();
  for (const g of f.ords || []) {
    ordMap.set(String(g._id ?? 'Other'), Number(g.orders) || 0);
  }
  const cats = new Set<string>([...qtyMap.keys(), ...ordMap.keys()]);
  const rows: CategoryReportRow[] = Array.from(cats).map((category) => {
    const v = qtyMap.get(category) || { qty: 0, revenue: 0 };
    return {
      category,
      qty: v.qty,
      revenue: Number(v.revenue.toFixed(2)),
      orders: ordMap.get(category) || 0,
    };
  });
  let out = rows;
  if (q.search) {
    const needle = q.search.toLowerCase();
    out = out.filter((r) => r.category.toLowerCase().includes(needle));
  }
  return out.sort((a, b) => b.revenue - a.revenue).slice(0, 500);
}

export interface HourlyReportRow {
  date: string; // YYYY-MM-DD (in requested tz)
  hour: number; // 0-23 local
  orders: number;
  revenue: number;
}

export async function queryHourlyReport(
  vendorId: string,
  q: ReportQuery
): Promise<HourlyReportRow[]> {
  const match: AggDoc = {
    vendorId,
    createdAt: { $gte: q.range.fromIso, $lt: q.range.toIso },
    status: { $ne: 'cancelled' },
  };
  if (q.orderType) match.$expr = { $eq: [ORDER_TYPE_EXPR, q.orderType] };

  const rows = (await OrderModel.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          $dateToString: {
            format: '%Y-%m-%d %H',
            date: { $dateFromString: { dateString: '$createdAt' } },
            timezone: q.tz,
          },
        },
        orders: { $sum: 1 },
        revenue: { $sum: { $ifNull: ['$total', 0] } },
      },
    },
    { $sort: { _id: -1 } },
    { $limit: 5000 },
  ])) as AggDoc[];

  return rows.map((r) => {
    const [date, hourStr] = String(r._id ?? '').split(' ');
    return {
      date: date || '',
      hour: Number(hourStr) || 0,
      orders: Number(r.orders) || 0,
      revenue: Number(r.revenue) || 0,
    };
  });
}

export { ORDER_SORTABLE as ORDER_REPORT_SORTABLE, BILL_SORTABLE as BILL_REPORT_SORTABLE, EXPORT_LIMIT };
