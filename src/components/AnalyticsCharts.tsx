import { useId, useState } from 'react';

export interface ChartPoint {
  label: string;
  revenue: number;
  orders: number;
}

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

export function HorizontalDistributionChart({
  title,
  items,
  currencySymbol = '₹',
  accentColor = '#0F172A',
}: {
  title: string;
  items: BarDatum[];
  currencySymbol?: string;
  accentColor?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4">
      <h2 className="font-display text-base font-bold text-slate-950">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No data available yet.</p>
      ) : (
        <div className="space-y-3.5">
          {items.map((item) => (
            <div key={item.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 truncate block">{item.label}</span>
                  {item.sublabel && <span className="text-[11px] text-slate-500">{item.sublabel}</span>}
                </div>
                <span className="font-mono font-bold text-slate-950 tabular-nums shrink-0">
                  {currencySymbol}
                  {item.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, (item.value / max) * 100)}%`,
                    backgroundColor: accentColor,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
