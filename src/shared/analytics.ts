import type { Bill, Order, OrderStatus, OrderType, PaymentMode } from './types';

export interface ChartPoint {
  label: string;
  revenue: number;
  orders: number;
}

// =========================================================================
// DATE RANGES
// =========================================================================

export type DatePresetKey = 'today' | '7d' | '30d' | '90d' | 'ytd' | 'custom';

export interface DateRange {
  /** Inclusive start (ms epoch, local midnight). */
  fromMs: number;
  /** Exclusive end (ms epoch, local midnight of the day AFTER `to`). */
  toMs: number;
  label: string;
}

export interface CustomRangeInput {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

const DAY_MS = 86_400_000;

export function startOfDayMs(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function endOfDayExclusiveMs(dayStr: string): number {
  const d = new Date(`${dayStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return Date.now();
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function presetRange(
  preset: Exclude<DatePresetKey, 'custom'>,
  custom?: CustomRangeInput
): DateRange {
  const now = Date.now();
  const todayStart = startOfDayMs(now);
  const tomorrowStart = todayStart + DAY_MS;

  switch (preset) {
    case 'today':
      return { fromMs: todayStart, toMs: tomorrowStart, label: 'Today' };
    case '7d':
      return {
        fromMs: todayStart - 6 * DAY_MS,
        toMs: tomorrowStart,
        label: 'Last 7 days',
      };
    case '30d':
      return {
        fromMs: todayStart - 29 * DAY_MS,
        toMs: tomorrowStart,
        label: 'Last 30 days',
      };
    case '90d':
      return {
        fromMs: todayStart - 89 * DAY_MS,
        toMs: tomorrowStart,
        label: 'Last 90 days',
      };
    case 'ytd': {
      const d = new Date(now);
      const jan1 = new Date(d.getFullYear(), 0, 1).getTime();
      return { fromMs: jan1, toMs: tomorrowStart, label: 'This year' };
    }
  }
}

export function customRange(input: CustomRangeInput): DateRange | null {
  if (!input.from || !input.to) return null;
  const fromMs = startOfDayMs(new Date(`${input.from}T00:00:00`).getTime());
  const toMs = endOfDayExclusiveMs(input.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) return null;
  return {
    fromMs,
    toMs,
    label: `${input.from} → ${input.to}`,
  };
}

export function resolveRange(
  preset: DatePresetKey,
  custom?: CustomRangeInput
): DateRange {
  if (preset === 'custom') {
    return customRange(custom || { from: '', to: '' }) || presetRange('30d');
  }
  return presetRange(preset);
}

/** Previous period of equal length immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const span = range.toMs - range.fromMs;
  return {
    fromMs: range.fromMs - span,
    toMs: range.fromMs,
    label: 'Previous period',
  };
}

export function inRange(tsMs: number, range: DateRange): boolean {
  return Number.isFinite(tsMs) && tsMs >= range.fromMs && tsMs < range.toMs;
}

export function orderTs(o: Order): number {
  return Date.parse(o.createdAt);
}

export function filterOrdersInRange(orders: Order[], range: DateRange): Order[] {
  return orders.filter((o) => inRange(orderTs(o), range));
}

export function filterBillsInRange(bills: Bill[], range: DateRange): Bill[] {
  return bills.filter((b) => inRange(Date.parse(b.createdAt), range));
}

// =========================================================================
// TIME BUCKETING
// =========================================================================

export type Granularity = 'day' | 'week' | 'month';

export function chooseGranularity(spanDays: number): Granularity {
  if (spanDays <= 45) return 'day';
  if (spanDays <= 180) return 'week';
  return 'month';
}

function startOfWeekMs(ms: number): number {
  const d = new Date(ms);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function bucketStart(ts: number, g: Granularity): number {
  if (g === 'day') return startOfDayMs(ts);
  if (g === 'week') return startOfWeekMs(ts);
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

function bucketEnd(start: number, g: Granularity): number {
  const d = new Date(start);
  if (g === 'day') d.setDate(d.getDate() + 1);
  else if (g === 'week') d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.getTime();
}

function bucketLabel(start: number, g: Granularity): string {
  const d = new Date(start);
  if (g === 'month') {
    return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  }
  if (g === 'week') {
    return `Wk ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
  }
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/**
 * Bucket orders into revenue/orders series across [range.fromMs, range.toMs).
 * Empty buckets are emitted as zeros so the chart axis stays continuous.
 */
export function bucketizeOrders(
  orders: Order[],
  range: DateRange,
  granularity?: Granularity
): ChartPoint[] {
  const g = granularity ?? chooseGranularity((range.toMs - range.fromMs) / DAY_MS);

  // Collect non-zero buckets first, then fill gaps between first/last activity
  // plus edges of the range so short ranges still render sensibly.
  const acc = new Map<number, { revenue: number; orders: number }>();
  let minStart = Infinity;
  let maxStart = -Infinity;
  for (const o of orders) {
    const ts = orderTs(o);
    if (!inRange(ts, range)) continue;
    const b = bucketStart(ts, g);
    const cur = acc.get(b) || { revenue: 0, orders: 0 };
    cur.revenue += o.total;
    cur.orders += 1;
    acc.set(b, cur);
    if (b < minStart) minStart = b;
    if (b > maxStart) maxStart = b;
  }

  // Anchor the series to calendar boundaries covering the whole range so
  // empty leading/trailing periods still appear.
  const first = bucketStart(range.fromMs, g);
  const lastActivity = maxStart === -Infinity ? first : Math.min(maxStart, bucketStart(range.toMs - 1, g));
  void minStart;

  const points: ChartPoint[] = [];
  for (let b = first; b <= lastActivity; b = bucketEnd(b, g)) {
    const hit = acc.get(b);
    points.push({
      label: bucketLabel(b, g),
      revenue: Number((hit?.revenue ?? 0).toFixed(2)),
      orders: hit?.orders ?? 0,
    });
    if (points.length > 400) break; // safety cap for tiny custom ranges misuse
  }
  return points;
}

// =========================================================================
// ORDER HELPERS
// =========================================================================

export function orderTypeOf(o: Order): OrderType {
  if (o.orderType) return o.orderType;
  return o.tableId ? 'dine_in' : 'takeaway';
}

export function orderTypeLabel(t: OrderType): string {
  if (t === 'delivery') return 'Delivery';
  if (t === 'takeaway') return 'Takeaway';
  return 'Dine-In';
}

export function isActiveOrder(o: Order): boolean {
  return o.status !== 'completed' && o.status !== 'cancelled';
}

export const ORDER_STATUSES: OrderStatus[] = [
  'placed',
  'preparing',
  'ready',
  'completed',
  'cancelled',
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  placed: 'Placed',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const PAYMENT_MODES: PaymentMode[] = ['cash', 'upi', 'card', 'split'];

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  split: 'Split',
};

// =========================================================================
// EXPORT — CSV
// =========================================================================

export function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) lines.push(r.map(csvCell).join(','));
  return lines.join('\r\n');
}

export function downloadBlob(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  downloadBlob(filename, buildCsv(headers, rows), 'text/csv;charset=utf-8');
}


// =========================================================================
// EXPORT — minimal real PDF (Helvetica, paginated text tables)
// =========================================================================

const PDF_PAGE_W = 595.28; // A4 width in points
const PDF_PAGE_H = 841.89; // A4 height in points
const PDF_MARGIN = 42;
const PDF_TITLE_SIZE = 15;
const PDF_META_SIZE = 9;
const PDF_SUMMARY_SIZE = 9;
const PDF_HEADER_SIZE = 8.5;
const PDF_BODY_SIZE = 8;

function pdfSanitize(s: string): string {
  // Keep output pure printable ASCII so byte offsets stay exact.
  return s
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/[₹]/g, 'Rs ')
    .trim();
}

function pdfEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function approxTextWidth(text: string, size: number): number {
  return text.length * size * 0.5;
}

export interface PdfColumn {
  header: string;
  /** Fraction of usable page width. */
  width: number;
  align?: 'left' | 'right';
}

interface PdfCell {
  text: string;
  x: number;
  size: number;
  bold: boolean;
  align: 'left' | 'right';
  /** Right edge of the cell's column — used for right alignment. */
  right: number;
}

interface PdfLine {
  cells: PdfCell[];
  height: number;
}

/**
 * Generates a real, dependency-free, paginated PDF report. All text is
 * sanitized to printable ASCII so the xref byte offsets are exact.
 */
export function buildPdfDocument(opts: {
  title: string;
  meta?: string[];
  summary?: { label: string; value: string }[];
  columns: PdfColumn[];
  rows: (string | number | null | undefined)[][];
}): Uint8Array {
  const usableW = PDF_PAGE_W - PDF_MARGIN * 2;

  // Column geometry
  const colLeft: number[] = [];
  const colRight: number[] = [];
  {
    let x = PDF_MARGIN;
    for (const c of opts.columns) {
      colLeft.push(x);
      x += c.width * usableW;
      colRight.push(x - 6);
    }
  }

  const lines: PdfLine[] = [];
  const textLine = (text: string, size: number, bold: boolean, height: number) => {
    lines.push({
      cells: [
        {
          text: pdfSanitize(text),
          x: PDF_MARGIN,
          size,
          bold,
          align: 'left',
          right: PDF_MARGIN + usableW,
        },
      ],
      height,
    });
  };

  textLine(opts.title, PDF_TITLE_SIZE, true, 20);
  for (const m of opts.meta || []) textLine(m, PDF_META_SIZE, false, 11);
  if (opts.summary && opts.summary.length > 0) {
    lines.push({ cells: [], height: 6 });
    const perRow = 2;
    for (let i = 0; i < opts.summary.length; i += perRow) {
      const chunk = opts.summary.slice(i, i + perRow);
      const cells: PdfCell[] = chunk.map((s, j) => ({
        text: pdfSanitize(`${s.label}: ${s.value}`),
        x: PDF_MARGIN + j * (usableW / perRow),
        size: PDF_SUMMARY_SIZE,
        bold: false,
        align: 'left',
        right: PDF_MARGIN + usableW,
      }));
      lines.push({ cells, height: 12 });
    }
  }
  lines.push({ cells: [], height: 8 });

  const headerLine: PdfLine = {
    cells: opts.columns.map((c, i) => ({
      text: pdfSanitize(c.header.toUpperCase()),
      x: colLeft[i] + 2,
      size: PDF_HEADER_SIZE,
      bold: true,
      align: c.align || 'left',
      right: colRight[i],
    })),
    height: 15,
  };
  lines.push(headerLine);

  const maxCharsFor = (colIdx: number) => {
    const w = (colRight[colIdx] - colLeft[colIdx] - 8) / PDF_BODY_SIZE / 0.5;
    return Math.max(4, Math.floor(w));
  };

  for (const row of opts.rows) {
    const cells: PdfCell[] = opts.columns.map((c, i) => {
      const raw = row[i] === null || row[i] === undefined ? '' : String(row[i]);
      const max = maxCharsFor(i);
      const text =
        raw.length > max ? `${raw.slice(0, Math.max(1, max - 1))}.` : raw;
      return {
        text: pdfSanitize(text),
        x: colLeft[i] + 2,
        size: PDF_BODY_SIZE,
        bold: false,
        align: c.align || 'left',
        right: colRight[i],
      };
    });
    lines.push({ cells, height: PDF_BODY_SIZE + 4 });
  }

  // ---- Paginate ----
  const pages: PdfLine[][] = [];
  let cur: PdfLine[] = [];
  let y = PDF_PAGE_H - PDF_MARGIN;
  for (const line of lines) {
    if (y - line.height < PDF_MARGIN + 10) {
      pages.push(cur);
      cur = [];
      y = PDF_PAGE_H - PDF_MARGIN;
      cur.push(headerLine);
      y -= headerLine.height + 2;
    }
    cur.push(line);
    y -= line.height;
  }
  pages.push(cur);

  // ---- Emit PDF objects ----
  const chunks: string[] = [];
  const offsets: number[] = [];
  let byteLen = 0;
  const push = (s: string) => {
    chunks.push(s);
    byteLen += s.length; // all content is ASCII
  };
  const emitObj = (id: number, body: string) => {
    offsets[id] = byteLen;
    push(`${id} 0 obj\n${body}\nendobj\n`);
  };

  push('%PDF-1.4\n');

  const fontRegularId = 1;
  const fontBoldId = 2;
  const pageIds: number[] = [];
  const contentIds: number[] = [];

  let nextId = 3;
  for (let p = 0; p < pages.length; p++) {
    pageIds.push(nextId++);
    contentIds.push(nextId++);
  }
  const pagesId = nextId++;
  const catalogId = nextId++;

  // Content streams first so we can reference them from page objects
  const contentStreams: string[] = [];
  for (const pageLines of pages) {
    let s = '';
    let cy = PDF_PAGE_H - PDF_MARGIN;
    for (const line of pageLines) {
      cy -= Math.max(line.height, PDF_BODY_SIZE + 2);
      const baseline = cy + 2;
      for (const cell of line.cells) {
        if (!cell.text) continue;
        let tx = cell.x;
        if (cell.align === 'right') {
          tx = cell.right - approxTextWidth(cell.text, cell.size) - 2;
        }
        const fontTag = cell.bold ? '/F2' : '/F1';
        s += `BT ${fontTag} ${cell.size} Tf ${tx.toFixed(2)} ${baseline.toFixed(2)} Td (${pdfEscape(cell.text)}) Tj ET\n`;
      }
    }
    contentStreams.push(s);
  }

  emitObj(fontRegularId, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  emitObj(fontBoldId, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  for (let p = 0; p < pages.length; p++) {
    const stream = contentStreams[p];
    emitObj(
      contentIds[p],
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
    );
    emitObj(
      pageIds[p],
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentIds[p]} 0 R >>`
    );
  }

  emitObj(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
  );
  emitObj(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  const xrefStart = byteLen;
  const totalObjs = catalogId;
  push(`xref\n0 ${totalObjs + 1}\n`);
  push('0000000000 65535 f \n');
  for (let i = 1; i <= totalObjs; i++) {
    const off = offsets[i] ?? 0;
    push(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${totalObjs + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  return new TextEncoder().encode(chunks.join(''));
}

export function downloadPdf(filename: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// =========================================================================
// SERVER ANALYTICS API — payload types (GET /api/vendor/analytics)
// =========================================================================

export interface AnalyticsKpiBlock {
  revenue: number;
  orders: number;
  aov: number;
  completed: number;
  pending: number;
  cancelled: number;
  series: ChartPoint[];
}

export interface VendorAnalyticsResponse {
  range: { from: number; to: number; interval: Granularity; tz: string };
  current: AnalyticsKpiBlock & {
    orderTypes: Record<OrderType, number>;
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
  previous?: AnalyticsKpiBlock;
}

// ---- Reports API (GET /api/vendor/reports/:report) ----

export interface ReportListResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  summary?: Record<string, unknown>;
  exported?: boolean;
  truncated?: boolean;
}

export interface OrdersReportSummary {
  orders: number;
  revenue: number;
  aov: number;
  completed: number;
  cancelled: number;
  unpaid: number;
}

export interface BillsReportSummary {
  count: number;
  revenue: number;
  avgBill: number;
  byMode: Record<string, { count: number; total: number }>;
}

export interface ProductReportRow {
  key: string;
  name: string;
  category: string;
  qty: number;
  revenue: number;
  orders: number;
}

export interface CategoryReportRow {
  category: string;
  qty: number;
  revenue: number;
  orders: number;
}

export interface HourlyReportRow {
  date: string;
  hour: number;
  orders: number;
  revenue: number;
}

export interface ReportRowsResponse<T> {
  rows: T[];
  count: number;
}
