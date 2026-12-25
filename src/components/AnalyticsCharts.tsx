import { useId, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { TrendingDown, TrendingUp } from 'lucide-react';

export interface ChartPoint {
  label: string;
  revenue: number;
  orders: number;
}

const EASE = [0.16, 1, 0.3, 1] as const;

interface RevenueOrdersChartProps {
  data: ChartPoint[];
  currencySymbol?: string;
  accentColor?: string;
  title: string;
  subtitle?: string;
}

export function RevenueOrdersChart({
  data,
  currencySymbol = '₹',
  accentColor = '#0F172A',
  title,
  subtitle,
}: RevenueOrdersChartProps) {
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useId();

  const points = data.length > 0 ? data : [{ label: 'Now', revenue: 0, orders: 0 }];
  const values = points.map((d) => (metric === 'revenue' ? d.revenue : d.orders));
  const maxVal = Math.max(1, ...values);

  const width = 640;
  const height = 220;
  const padX = 28;
  const padTop = 20;
  const padBottom = 28;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const coords = points.map((pt, i) => {
    const x = points.length === 1 ? padX + plotW / 2 : padX + (i / (points.length - 1)) * plotW;
    const val = metric === 'revenue' ? pt.revenue : pt.orders;
    const y = padTop + plotH - (val / maxVal) * plotH;
    return { x, y, pt, val };
  });

  const linePath = coords
    .map((c, i) => {
      if (i === 0) return `M ${c.x} ${c.y}`;
      const prev = coords[i - 1];
      const cx = (prev.x + c.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
    })
    .join(' ');

  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${padTop + plotH} L ${coords[0].x} ${padTop + plotH} Z`
      : '';

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-950">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          {activePoint && (
            <div className="text-right pr-2 border-r border-slate-200">
              <p className="text-[11px] text-slate-500 font-mono">{activePoint.pt.label}</p>
              <p className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                {metric === 'revenue'
                  ? `${currencySymbol}${activePoint.pt.revenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                  : `${activePoint.pt.orders} orders`}
              </p>
            </div>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setMetric('revenue')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                metric === 'revenue' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              Revenue
            </button>
            <button
              type="button"
              onClick={() => setMetric('orders')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                metric === 'orders' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              Orders
            </button>
          </div>
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-52 overflow-visible"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + plotH * (1 - t);
            return (
              <line
                key={t}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            );
          })}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={accentColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {coords.map((c, idx) => {
            const isHovered = hoverIdx === idx;
            return (
              <g key={idx}>
                {isHovered && (
                  <line
                    x1={c.x}
                    y1={padTop}
                    x2={c.x}
                    y2={padTop + plotH}
                    stroke="#94A3B8"
                    strokeDasharray="2 2"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isHovered ? 5 : 3.2}
                  fill="#FFFFFF"
                  stroke={accentColor}
                  strokeWidth={isHovered ? 2.5 : 2}
                />
                <text
                  x={c.x}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {c.pt.label}
                </text>
                <rect
                  x={c.x - plotW / Math.max(1, coords.length) / 2}
                  y={padTop}
                  width={plotW / Math.max(1, coords.length)}
                  height={plotH + padBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface BarDatum {
  label: string;
  value: number;
  sublabel?: string;
}

export function Sparkline({
  data,
  color = '#0F172A',
  width = 96,
  height = 32,
}: {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
}) {
  const gradId = useId();
  if (data.length < 2) return <div style={{ width, height }} />;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const pad = 3;
  const coords = data.map((v, i) => ({
    x: pad + (i / (data.length - 1)) * (width - pad * 2),
    y: height - pad - ((v - min) / range) * (height - pad * 2),
  }));
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DeltaBadge({ value, invert = false }: { value: number | null; invert?: boolean }) {
  if (value === null || !Number.isFinite(value)) return null;
  const positive = value > 0;
  const neutral = Math.abs(value) < 0.05;
  const good = invert ? !positive : positive;
  const Icon = positive ? TrendingUp : TrendingDown;
  const tone = neutral
    ? 'bg-slate-100 text-slate-500'
    : good
      ? 'bg-emerald-50 text-emerald-700'
      : 'bg-red-50 text-red-600';
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${tone}`}>
      {!neutral && <Icon className="w-3 h-3" />}
      {neutral ? '0%' : `${positive ? '+' : ''}${value.toFixed(1)}%`}
    </span>
  );
}

interface StatCardProps {
  index?: number;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  invertDelta?: boolean;
  spark?: number[];
  sparkColor?: string;
  iconClassName?: string;
  className?: string;
}

export function StatCard({
  index = 0,
  icon,
  label,
  value,
  sub,
  delta,
  deltaLabel,
  invertDelta,
  spark,
  sparkColor = '#0F172A',
  iconClassName = 'bg-slate-100 text-slate-600',
  className = '',
}: StatCardProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE, delay: reduceMotion ? 0 : index * 0.05 }}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 transition-shadow duration-200 hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.18)] ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">{label}</p>
          <p className="font-mono text-2xl sm:text-[1.7rem] font-bold text-slate-950 mt-1.5 tabular-nums leading-tight">
            {value}
          </p>
        </div>
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconClassName}`}>
          {icon}
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {delta !== undefined && delta !== null && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <DeltaBadge value={delta} invert={invertDelta} />
              {deltaLabel && <span className="text-[11px] text-slate-400">{deltaLabel}</span>}
            </div>
          )}
          {sub && <p className="text-xs text-slate-500 mt-1 truncate">{sub}</p>}
        </div>
        {spark && spark.length > 1 && (
          <Sparkline data={spark} color={sparkColor} width={88} height={30} />
        )}
      </div>
    </motion.div>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  centerLabel,
  centerValue,
  formatValue,
  size = 168,
  thickness = 20,
}: {
  segments: DonutSegment[];
  centerLabel?: string;
  centerValue?: string;
  formatValue?: (v: number) => string;
  size?: number;
  thickness?: number;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  const fmt = formatValue || ((v: number) => v.toLocaleString('en-IN'));

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F1F5F9" strokeWidth={thickness} />
          {total > 0 &&
            segments.map((s) => {
              const frac = s.value / total;
              const dash = `${Math.max(0, frac * c - 2)} ${c}`;
              const offset = -acc * c;
              acc += frac;
              return (
                <circle
                  key={s.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={thickness}
                  strokeDasharray={dash}
                  strokeDashoffset={offset}
                  strokeLinecap="butt"
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-xl font-bold text-slate-950 tabular-nums">{centerValue ?? fmt(total)}</span>
          {centerLabel && <span className="text-[11px] text-slate-500">{centerLabel}</span>}
        </div>
      </div>
      <ul className="flex-1 w-full space-y-2.5 min-w-0">
        {segments.map((s) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          return (
            <li key={s.label} className="flex items-center gap-2.5 text-sm">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
              <span className="text-slate-700 truncate flex-1">{s.label}</span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">{pct.toFixed(0)}%</span>
              <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums w-16 text-right">
                {fmt(s.value)}
              </span>
            </li>
          );
        })}
        {total === 0 && <li className="text-sm text-slate-400">No orders in this period.</li>}
      </ul>
    </div>
  );
}

interface RevenueTrendChartProps {
  data: ChartPoint[];
  /** Previous-period series of equal length, rendered as a dashed comparison line. */
  compareData?: ChartPoint[];
  currencySymbol?: string;
  accentColor?: string;
  title: string;
  subtitle?: string;
  compareLabel?: string;
}

export function RevenueTrendChart({
  data,
  compareData,
  currencySymbol = '₹',
  accentColor = '#0F172A',
  title,
  subtitle,
  compareLabel = 'Previous period',
}: RevenueTrendChartProps) {
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useId();

  const points = data.length > 0 ? data : [{ label: 'Now', revenue: 0, orders: 0 }];
  const cmp = compareData && compareData.length > 0 ? compareData : null;

  const values = points.map((d) => (metric === 'revenue' ? d.revenue : d.orders));
  const cmpValues = cmp ? cmp.map((d) => (metric === 'revenue' ? d.revenue : d.orders)) : [];
  const maxVal = Math.max(1, ...values, ...cmpValues);

  const width = 640;
  const height = 240;
  const padX = 8;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const toCoords = (vals: number[], labels: string[]) =>
    vals.map((val, i) => ({
      x: vals.length === 1 ? padX + plotW / 2 : padX + (i / (vals.length - 1)) * plotW,
      y: padTop + plotH - (val / maxVal) * plotH,
      val,
      label: labels[i] ?? '',
    }));

  const coords = toCoords(values, points.map((p) => p.label));
  const cmpCoords = cmp ? toCoords(cmpValues, cmp.map((p) => p.label)) : null;

  const smoothPath = (cs: { x: number; y: number }[]) =>
    cs
      .map((c, i) => {
        if (i === 0) return `M ${c.x} ${c.y}`;
        const prev = cs[i - 1];
        const cx = (prev.x + c.x) / 2;
        return `C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
      })
      .join(' ');

  const linePath = smoothPath(coords);
  const cmpPath = cmpCoords && cmpCoords.length > 1 ? smoothPath(cmpCoords) : null;
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${padTop + plotH} L ${coords[0].x} ${padTop + plotH} Z`;

  const activePoint = hoverIdx !== null ? coords[Math.min(hoverIdx, coords.length - 1)] : coords[coords.length - 1];
  const activeCmp = cmpCoords && hoverIdx !== null ? cmpCoords[Math.min(hoverIdx, cmpCoords.length - 1)] : null;
  const hoverBands = coords.map((c, i) => {
    const left = i === 0 ? padX : (coords[i - 1].x + c.x) / 2;
    const right = i === coords.length - 1 ? width - padX : (c.x + coords[i + 1].x) / 2;
    return { left, width: Math.max(4, right - left) };
  });
  const fmtVal = (v: number) =>
    metric === 'revenue'
      ? `${currencySymbol}${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
      : `${v.toLocaleString('en-IN')} orders`;

  const tickCount = Math.min(6, points.length);
  const tickIndexes = Array.from({ length: tickCount }, (_, i) =>
    points.length <= 1 ? 0 : Math.round((i / (tickCount - 1)) * (points.length - 1))
  );

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-slate-950">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          {activePoint && (
            <div className="text-right pr-2 border-r border-slate-200 min-w-0">
              <p className="text-[11px] text-slate-500 font-mono truncate max-w-[140px]">{activePoint.label}</p>
              <p className="font-mono text-sm font-bold text-slate-950 tabular-nums whitespace-nowrap">
                {fmtVal(activePoint.val)}
              </p>
              {activeCmp && (
                <p className="text-[11px] text-slate-400 font-mono whitespace-nowrap">
                  {compareLabel}: {fmtVal(activeCmp.val)}
                </p>
              )}
            </div>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['revenue', 'orders'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer capitalize ${
                  metric === m ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="w-full overflow-hidden mt-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-56 sm:h-60 overflow-visible"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.16" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + plotH * (1 - t);
            const labelVal = maxVal * t;
            return (
              <g key={t}>
                <line x1={padX} y1={y} x2={width - padX} y2={y} stroke="#EEF2F6" strokeWidth="1" />
                <text x={width - padX} y={y - 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {metric === 'revenue'
                    ? `${currencySymbol}${labelVal >= 1000 ? `${(labelVal / 1000).toFixed(1)}k` : labelVal.toFixed(0)}`
                    : labelVal.toFixed(0)}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill={`url(#${gradId})`} />
          {cmpPath && (
            <path d={cmpPath} fill="none" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4 4" strokeLinecap="round" />
          )}
          <path d={linePath} fill="none" stroke={accentColor} strokeWidth="2.5" strokeLinecap="round" />

          {cmpCoords &&
            cmpCoords.map((c, idx) =>
              idx % Math.max(1, Math.ceil(cmpCoords.length / 12)) === 0 ? (
                <circle key={`cmp-${idx}`} cx={c.x} cy={c.y} r="2" fill="#CBD5E1" />
              ) : null
            )}

          {coords.map((c, idx) => {
            const isHovered = hoverIdx === idx;
            return (
              <g key={idx}>
                {isHovered && (
                  <line x1={c.x} y1={padTop} x2={c.x} y2={padTop + plotH} stroke="#94A3B8" strokeDasharray="2 2" strokeWidth="1" />
                )}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isHovered ? 5 : 3}
                  fill="#FFFFFF"
                  stroke={accentColor}
                  strokeWidth={isHovered ? 2.5 : 2}
                />
                {tickIndexes.includes(idx) && points.length > 2 && (
                  <text x={c.x} y={height - 8} textAnchor="middle" className="fill-slate-400 text-[10px] font-mono">
                    {c.label}
                  </text>
                )}
                <rect
                  x={hoverBands[idx].left}
                  y={padTop - 6}
                  width={hoverBands[idx].width}
                  height={plotH + padBottom + 6}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {cmpPath && (
        <div className="flex items-center gap-4 mt-1 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 rounded-full" style={{ backgroundColor: accentColor }} /> Current period
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-slate-400" /> {compareLabel}
          </span>
        </div>
      )}
    </div>
  );
}

export interface HourBucket {
  /** Hour of day 0-23 (local). */
  hour: number;
  orders: number;
  revenue: number;
}

export function PeakHoursChart({
  data,
  currencySymbol = '₹',
  accentColor = '#0F172A',
  title,
  subtitle,
}: {
  data: HourBucket[];
  currencySymbol?: string;
  accentColor?: string;
  title: string;
  subtitle?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const byHour = new Map(data.map((d) => [d.hour, d]));
  const buckets: HourBucket[] = Array.from({ length: 24 }, (_, h) => byHour.get(h) || { hour: h, orders: 0, revenue: 0 });
  const maxOrders = Math.max(1, ...buckets.map((b) => b.orders));
  const peak = buckets.reduce((a, b) => (b.orders > a.orders ? b : a), buckets[0]);
  const hasData = buckets.some((b) => b.orders > 0);
  const active = hover !== null ? buckets[hover] : null;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4 h-full">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-950">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {hasData && peak.orders > 0 && (
          <div className="text-right shrink-0">
            <p className="text-[11px] text-slate-500">Peak hour</p>
            <p className="text-sm font-bold text-slate-950 tabular-nums">
              {String(peak.hour).padStart(2, '0')}:00
              <span className="text-slate-400 font-medium"> · {peak.orders} orders</span>
            </p>
          </div>
        )}
      </div>

      {!hasData ? (
        <p className="text-sm text-slate-500 py-8 text-center">No orders in this period.</p>
      ) : (
        <>
          <div
            className="flex items-end gap-[3px] h-28 sm:h-32"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHover(null)}
          >
            {buckets.map((b) => {
              const hPct = Math.max(3, (b.orders / maxOrders) * 100);
              const isPeak = b.hour === peak.hour && b.orders > 0;
              const isHover = hover === b.hour;
              return (
                <div
                  key={b.hour}
                  className="flex-1 min-w-0 flex flex-col justify-end h-full"
                  onMouseEnter={() => setHover(b.hour)}
                >
                  <div
                    className="w-full rounded-t-sm transition-all duration-150"
                    style={{
                      height: `${hPct}%`,
                      backgroundColor: isPeak || isHover ? accentColor : '#CBD5E1',
                      opacity: isHover && !isPeak ? 0.9 : 1,
                    }}
                    title={`${String(b.hour).padStart(2, '0')}:00 — ${b.orders} orders · ${currencySymbol}${b.revenue.toFixed(0)}`}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex gap-[3px] text-[9px] font-mono text-slate-400">
            {buckets.map((b, i) => (
              <div key={b.hour} className="flex-1 min-w-0 text-center">
                {i % 3 === 0 ? `${String(b.hour).padStart(2, '0')}` : ''}
              </div>
            ))}
          </div>
          {active && (
            <p className="text-xs text-slate-600 tabular-nums">
              <span className="font-semibold text-slate-900">{String(active.hour).padStart(2, '0')}:00–{String((active.hour + 1) % 24).padStart(2, '0')}:00</span>
              {' · '}
              {active.orders} orders · {currencySymbol}
              {active.revenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function HorizontalDistributionChart({
  title,
  items,
  currencySymbol = '₹',
  accentColor = '#0F172A',
  formatValue,
  subtitle,
}: {
  title: string;
  items: BarDatum[];
  currencySymbol?: string;
  accentColor?: string;
  formatValue?: (v: number) => string;
  subtitle?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const fmt = formatValue || ((v: number) => `${currencySymbol}${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4 h-full">
      <div>
        <h2 className="font-display text-base font-bold text-slate-950">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No data available yet.</p>
      ) : (
        <div className="space-y-3.5">
          {items.map((item, idx) => (
            <div key={item.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 truncate block">{item.label}</span>
                  {item.sublabel && <span className="text-[11px] text-slate-500">{item.sublabel}</span>}
                </div>
                <span className="font-mono font-bold text-slate-950 tabular-nums shrink-0">
                  {fmt(item.value)}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(4, (item.value / max) * 100)}%` }}
                  transition={{ duration: 0.5, ease: EASE, delay: idx * 0.04 }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: accentColor }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
