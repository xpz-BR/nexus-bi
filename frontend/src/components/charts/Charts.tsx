import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CHART_COLORS, categoryColor } from '../../lib/chart';
import { cn } from '../../lib/cn';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatDate,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  formatPercent,
} from '../../lib/format';
import { useReducedMotion } from '../../lib/hooks';
import { parseIsoDate } from '../../lib/dates';
import type {
  CategoryMetric,
  DistributionBucket,
  Granularity,
  ProductMetric,
  SeriesPoint,
  WeekdayMetric,
} from '../../types/api';

// ---------------------------------------------------------------------------
// Shared chart styling & tooltip plumbing
// ---------------------------------------------------------------------------

const TICK_STYLE = {
  fill: CHART_COLORS.ink3,
  fontSize: 11,
  fontFamily: '"Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif',
} as const;

const RULER_TICK_LINE = { stroke: CHART_COLORS.tick, strokeWidth: 1 } as const;
const RULER_AXIS_LINE = { stroke: CHART_COLORS.axis, strokeWidth: 1 } as const;

function CrossDot({ cx, cy, color }: { cx?: number; cy?: number; color: string }) {
  if (cx === undefined || cy === undefined) return null;
  return (
    <g aria-hidden="true">
      <line x1={cx - 3.5} y1={cy} x2={cx + 3.5} y2={cy} stroke={color} strokeWidth={1.3} />
      <line x1={cx} y1={cy - 3.5} x2={cx} y2={cy + 3.5} stroke={color} strokeWidth={1.3} />
    </g>
  );
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface TooltipPayloadEntry {
  payload?: Record<string, unknown>;
}

interface BaseTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string | number;
}

function TooltipFrame({
  label,
  rows,
}: {
  label: string;
  rows: Array<{ label: string; value: string; swatch?: string; valueClass?: string; dashed?: boolean }>;
}) {
  return (
    <div className="min-w-[152px] rounded-[12px] border border-line bg-[#1E1E23]/95 px-3 py-2.5 text-[11.5px] shadow-[0_16px_40px_-20px_rgba(0,0,0,0.9)] backdrop-blur">
      <p className="text-[10.5px] font-medium text-ink-3">{label}</p>
      <ul className="mt-1.5 space-y-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-baseline justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-2">
              {row.dashed ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-0 w-2.5 border-t border-dashed"
                  style={{ borderColor: row.swatch ?? CHART_COLORS.ink3 }}
                />
              ) : row.swatch ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-[3px] w-2.5 rounded-full"
                  style={{ backgroundColor: row.swatch }}
                />
              ) : null}
              {row.label}
            </span>
            <span className={cn('font-medium tabular-nums text-ink', row.valueClass)}>{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function monthTick(iso: string): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  return MONTHS_SHORT[parts.month - 1] ?? iso;
}

function axisTick(iso: string, granularity: Granularity): string {
  if (granularity === 'month') return monthTick(iso);
  return formatDate(iso, 'short');
}

function bucketLabel(point: SeriesPoint, granularity: Granularity): string {
  if (granularity === 'week') return `Week of ${formatDate(point.period_start, 'short')}`;
  if (granularity === 'month') {
    const parts = parseIsoDate(point.period_start);
    return parts ? `${MONTHS_SHORT[parts.month - 1]} ${parts.year}` : point.label;
  }
  return formatDate(point.period_start, 'long');
}

function ChartEmpty({ height = 220 }: { height?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-xl border border-dashed border-line text-[12px] text-ink-3"
      style={{ height }}
    >
      No data in the selected period
    </div>
  );
}

function ChartFrame({
  label,
  height,
  children,
  className,
}: {
  label: string;
  height: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="img" aria-label={label} className={cn('w-full', className)} style={{ height }}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Revenue trend (current vs previous)
// ---------------------------------------------------------------------------

export type TrendMetric = 'revenue' | 'orders' | 'aov';

export const TREND_METRICS: Record<
  TrendMetric,
  {
    label: string;
    previousKey: 'previous_revenue' | 'previous_orders' | 'previous_aov';
    format: (value: number | null | undefined) => string;
    axis: (value: number) => string;
  }
> = {
  revenue: {
    label: 'Revenue',
    previousKey: 'previous_revenue',
    format: (value) => formatMoney(value),
    axis: (value) => formatCompactMoney(value),
  },
  orders: {
    label: 'Orders',
    previousKey: 'previous_orders',
    format: (value) => formatNumber(value),
    axis: (value) => formatCompactNumber(value),
  },
  aov: {
    label: 'Avg order value',
    previousKey: 'previous_aov',
    format: (value) => formatMoneyExact(value),
    axis: (value) => `$${formatCompactNumber(value)}`,
  },
};

type TrendDatum = SeriesPoint & { value: number; previous: number | null };

interface TrendTooltipProps extends BaseTooltipProps {
  metric: TrendMetric;
  granularity: Granularity;
  showCompare: boolean;
}

function TrendTooltip({ active, payload, metric, granularity, showCompare }: TrendTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as TrendDatum | undefined;
  if (!datum) return null;
  const meta = TREND_METRICS[metric];
  const rows: Array<{ label: string; value: string; swatch?: string; dashed?: boolean }> = [
    { label: 'Current', value: meta.format(datum.value), swatch: CHART_COLORS.accent },
  ];
  if (showCompare && datum.previous !== null && datum.previous !== undefined) {
    rows.push({ label: 'Previous', value: meta.format(datum.previous), swatch: CHART_COLORS.ink3, dashed: true });
    if (datum.previous > 0) {
      rows.push({
        label: 'Change',
        value: formatPercent(((datum.value - datum.previous) / datum.previous) * 100, { signed: true }),
      });
    }
  }
  return <TooltipFrame label={bucketLabel(datum, granularity)} rows={rows} />;
}

export function RevenueTrendChart({
  points,
  granularity,
  metric = 'revenue',
  showCompare = true,
  height = 260,
  ariaLabel,
}: {
  points: SeriesPoint[];
  granularity: Granularity;
  metric?: TrendMetric;
  showCompare?: boolean;
  height?: number;
  ariaLabel?: string;
}) {
  const reducedMotion = useReducedMotion();
  const meta = TREND_METRICS[metric];

  if (points.length === 0) return <ChartEmpty height={height} />;

  const data: TrendDatum[] = points.map((point) => {
    const previous = point[meta.previousKey];
    return {
      ...point,
      value: point[metric],
      previous: previous === undefined ? null : previous,
    };
  });
  const hasPrevious = data.some((point) => point.previous !== null);

  return (
    <ChartFrame
      height={height}
      label={ariaLabel ?? `${meta.label} over time, ${data.length} data points${showCompare && hasPrevious ? ', compared with the previous period' : ''}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" />
          <XAxis
            dataKey="period_start"
            tickFormatter={(value: string) => axisTick(value, granularity)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            minTickGap={30}
            tickMargin={6}
            interval="preserveStartEnd"
          />
          <YAxis
            width={58}
            tickFormatter={(value: number) => meta.axis(value)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            allowDecimals={metric === 'aov'}
            tickCount={5}
          />
          <Tooltip
            cursor={{ stroke: CHART_COLORS.accent, strokeDasharray: '2 2' }}
            content={(props) => (
              <TrendTooltip
                {...(props as unknown as BaseTooltipProps)}
                metric={metric}
                granularity={granularity}
                showCompare={showCompare}
              />
            )}
          />
          {showCompare && hasPrevious ? (
            <Line
              type="stepAfter"
              dataKey="previous"
              name="Previous period"
              stroke={CHART_COLORS.ink3}
              strokeWidth={1.25}
              strokeDasharray="3 3"
              dot={false}
              activeDot={{ r: 2.5, fill: CHART_COLORS.ink2, stroke: 'none' }}
              isAnimationActive={!reducedMotion}
              animationDuration={400}
              connectNulls={false}
            />
          ) : null}
          <Line
            type="stepAfter"
            dataKey="value"
            name={meta.label}
            stroke={CHART_COLORS.accent}
            strokeWidth={1.75}
            dot={data.length <= 24 ? (dotProps) => <CrossDot key={dotProps.index} cx={dotProps.cx} cy={dotProps.cy} color={CHART_COLORS.accent} /> : false}
            activeDot={{ r: 3.5, fill: CHART_COLORS.accent, stroke: CHART_COLORS.raised, strokeWidth: 1.5 }}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Orders bar chart
// ---------------------------------------------------------------------------

function OrdersTooltip({ active, payload, granularity }: BaseTooltipProps & { granularity: Granularity }) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as SeriesPoint | undefined;
  if (!datum) return null;
  return (
    <TooltipFrame
      label={bucketLabel(datum, granularity)}
      rows={[
        { label: 'Orders', value: formatNumber(datum.orders), swatch: CHART_COLORS.accent },
        { label: 'Revenue', value: formatMoney(datum.revenue) },
        { label: 'Avg order value', value: formatMoneyExact(datum.aov) },
      ]}
    />
  );
}

export function OrdersBarChart({
  points,
  granularity,
  height = 200,
}: {
  points: SeriesPoint[];
  granularity: Granularity;
  height?: number;
}) {
  const reducedMotion = useReducedMotion();
  if (points.length === 0) return <ChartEmpty height={height} />;
  return (
    <ChartFrame height={height} label={`Orders per ${granularity}, ${points.length} buckets`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" />
          <XAxis
            dataKey="period_start"
            tickFormatter={(value: string) => axisTick(value, granularity)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            minTickGap={26}
            tickMargin={6}
            interval="preserveStartEnd"
          />
          <YAxis
            width={40}
            tickFormatter={(value: number) => formatCompactNumber(value)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            allowDecimals={false}
            tickCount={4}
          />
          <Tooltip
            cursor={{ fill: 'rgba(127, 169, 255, 0.10)' }}
            content={(props) => (
              <OrdersTooltip {...(props as unknown as BaseTooltipProps)} granularity={granularity} />
            )}
          />
          <Bar
            dataKey="orders"
            name="Orders"
            fill={CHART_COLORS.accent}
            fillOpacity={0.9}
            radius={[5, 5, 0, 0]}
            maxBarSize={26}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Average order value line chart
// ---------------------------------------------------------------------------

function AovTooltip({ active, payload, granularity }: BaseTooltipProps & { granularity: Granularity }) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as SeriesPoint | undefined;
  if (!datum) return null;
  return (
    <TooltipFrame
      label={bucketLabel(datum, granularity)}
      rows={[
        { label: 'Avg order value', value: formatMoneyExact(datum.aov), swatch: CHART_COLORS.accent },
        { label: 'Revenue', value: formatMoney(datum.revenue) },
        { label: 'Orders', value: formatNumber(datum.orders) },
      ]}
    />
  );
}

export function AovLineChart({
  points,
  granularity,
  height = 200,
}: {
  points: SeriesPoint[];
  granularity: Granularity;
  height?: number;
}) {
  const reducedMotion = useReducedMotion();
  if (points.length === 0) return <ChartEmpty height={height} />;
  return (
    <ChartFrame height={height} label={`Average order value per ${granularity}, ${points.length} buckets`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" />
          <XAxis
            dataKey="period_start"
            tickFormatter={(value: string) => axisTick(value, granularity)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            minTickGap={26}
            tickMargin={6}
            interval="preserveStartEnd"
          />
          <YAxis
            width={48}
            tickFormatter={(value: number) => `$${formatCompactNumber(value)}`}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            tickCount={4}
          />
          <Tooltip
            cursor={{ stroke: CHART_COLORS.yellow, strokeDasharray: '2 2' }}
            content={(props) => (
              <AovTooltip {...(props as unknown as BaseTooltipProps)} granularity={granularity} />
            )}
          />
          <Line
            type="stepAfter"
            dataKey="aov"
            name="Avg order value"
            stroke={CHART_COLORS.yellow}
            strokeWidth={1.75}
            dot={points.length <= 24 ? (dotProps) => <CrossDot key={dotProps.index} cx={dotProps.cx} cy={dotProps.cy} color={CHART_COLORS.yellow} /> : false}
            activeDot={{ r: 3.5, fill: CHART_COLORS.yellow, stroke: CHART_COLORS.raised, strokeWidth: 1.5 }}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Horizontal category bars (clickable cross-filter)
// ---------------------------------------------------------------------------

interface HorizontalDatum {
  key: string;
  name: string;
  value: number;
  color: string;
  raw: Record<string, unknown>;
}

interface HorizontalTooltipProps extends BaseTooltipProps {
  renderRows: (datum: Record<string, unknown>) => Array<{ label: string; value: string }>;
}

function HorizontalTooltip({ active, payload, renderRows }: HorizontalTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as HorizontalDatum | undefined;
  if (!datum) return null;
  const rows = renderRows(datum.raw);
  return (
    <TooltipFrame
      label={datum.name}
      rows={rows.map((row, index) => ({
        ...row,
        swatch: index === 0 ? datum.color : undefined,
      }))}
    />
  );
}

function HorizontalBars({
  data,
  height,
  ariaLabel,
  onSelect,
  renderRows,
  yAxisWidth,
  barSize,
}: {
  data: HorizontalDatum[];
  height: number;
  ariaLabel: string;
  onSelect?: (key: string) => void;
  renderRows: (datum: Record<string, unknown>) => Array<{ label: string; value: string }>;
  yAxisWidth: number;
  barSize: number;
}) {
  const reducedMotion = useReducedMotion();
  if (data.length === 0) return <ChartEmpty height={Math.min(height, 240)} />;
  return (
    <ChartFrame height={height} label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barCategoryGap={6}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" horizontal={false} />
          <XAxis
            type="number"
            tickFormatter={(value: number) => formatCompactMoney(value)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={4}
            axisLine={RULER_AXIS_LINE}
            tickCount={4}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={yAxisWidth}
            tick={{ ...TICK_STYLE, fill: CHART_COLORS.ink2, fontSize: 10.5 }}
            tickLine={RULER_TICK_LINE}
            tickSize={4}
            axisLine={RULER_AXIS_LINE}
            interval={0}
          />
          <Tooltip
            cursor={{ fill: 'rgba(127, 169, 255, 0.08)' }}
            content={(props) => (
              <HorizontalTooltip {...(props as unknown as BaseTooltipProps)} renderRows={renderRows} />
            )}
          />
          <Bar
            dataKey="value"
            name="Revenue"
            radius={[0, 5, 5, 0]}
            maxBarSize={barSize}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
            onClick={(entry: unknown) => {
              if (!onSelect) return;
              const record = entry as { key?: string; payload?: HorizontalDatum };
              const key = record?.payload?.key ?? record?.key;
              if (key) onSelect(key);
            }}
            style={{ cursor: onSelect ? 'pointer' : undefined }}
          >
            {data.map((datum) => (
              <Cell key={datum.key} fill={datum.color} fillOpacity={datum.raw.__dimmed ? 0.3 : 0.92} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function CategoryBarChart({
  categories,
  selected,
  onSelect,
}: {
  categories: CategoryMetric[];
  selected?: string;
  onSelect: (category: string) => void;
}) {
  const data: HorizontalDatum[] = categories.map((item, index) => ({
    key: item.category,
    name: item.category,
    value: item.revenue,
    color: categoryColor(item.category, index),
    raw: {
      ...item,
      __dimmed: Boolean(selected && selected !== item.category),
    },
  }));
  const height = Math.max(categories.length * 34 + 22, 120);
  return (
    <HorizontalBars
      data={data}
      height={height}
      ariaLabel={`Revenue by category, ${categories.length} categories. Use the ledger below to filter.`}
      onSelect={onSelect}
      yAxisWidth={92}
      barSize={15}
      renderRows={(raw) => {
        const item = raw as unknown as CategoryMetric;
        return [
          { label: 'Revenue', value: formatMoney(item.revenue) },
          { label: 'Share of revenue', value: `${item.share_pct.toFixed(1)}%` },
          { label: 'Orders', value: formatNumber(item.orders) },
          { label: 'Growth vs prior', value: formatPercent(item.growth_pct, { signed: true }) },
        ];
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Product bars (top N, clickable cross-filter)
// ---------------------------------------------------------------------------

export function ProductBarChart({
  products,
  selected,
  onSelect,
}: {
  products: ProductMetric[];
  selected?: string;
  onSelect: (productId: string) => void;
}) {
  const data: HorizontalDatum[] = products.map((item) => ({
    key: item.product_id,
    name: item.product_name,
    value: item.revenue,
    color: CHART_COLORS.accent,
    raw: {
      ...item,
      __dimmed: Boolean(selected && selected !== item.product_id),
    },
  }));
  const height = Math.max(products.length * 32 + 22, 120);
  return (
    <HorizontalBars
      data={data}
      height={height}
      ariaLabel={`Top ${products.length} products by net revenue`}
      onSelect={onSelect}
      yAxisWidth={132}
      barSize={13}
      renderRows={(raw) => {
        const item = raw as unknown as ProductMetric;
        return [
          { label: 'Revenue', value: formatMoney(item.revenue) },
          { label: 'Units sold', value: formatNumber(item.units_sold) },
          { label: 'Share of revenue', value: `${item.revenue_share.toFixed(1)}%` },
          { label: 'Growth vs prior', value: formatPercent(item.growth_pct, { signed: true }) },
        ];
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Order value distribution
// ---------------------------------------------------------------------------

const DISTRIBUTION_TICKS: Record<string, string> = {
  under_100: '<$100',
  '100_249': '$100–249',
  '250_499': '$250–499',
  '500_999': '$500–999',
  '1000_2499': '$1k–2.5k',
  '2500_plus': '$2.5k+',
};

function DistributionTooltip({ active, payload }: BaseTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as DistributionBucket | undefined;
  if (!datum) return null;
  return (
    <TooltipFrame
      label={datum.label}
      rows={[
        { label: 'Orders', value: `${formatNumber(datum.orders)} (${datum.share_pct.toFixed(1)}%)`, swatch: CHART_COLORS.accent },
        { label: 'Revenue', value: formatMoney(datum.revenue) },
      ]}
    />
  );
}

export function DistributionBarChart({
  buckets,
  height = 210,
}: {
  buckets: DistributionBucket[];
  height?: number;
}) {
  const reducedMotion = useReducedMotion();
  if (buckets.length === 0) return <ChartEmpty height={height} />;
  const data = buckets.map((bucket) => ({ ...bucket, tick: DISTRIBUTION_TICKS[bucket.key] ?? bucket.label }));
  return (
    <ChartFrame height={height} label="Order value distribution: orders per order-total bucket">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" />
          <XAxis
            dataKey="tick"
            tick={{ ...TICK_STYLE, fontSize: 9.5 }}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            interval={0}
            tickMargin={6}
          />
          <YAxis
            width={36}
            tickFormatter={(value: number) => formatCompactNumber(value)}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            allowDecimals={false}
            tickCount={4}
          />
          <Tooltip
            cursor={{ fill: 'rgba(103, 232, 249, 0.10)' }}
            content={(props) => <DistributionTooltip {...(props as unknown as BaseTooltipProps)} />}
          />
          <Bar
            dataKey="orders"
            name="Orders"
            fill={CHART_COLORS.yellow}
            fillOpacity={0.9}
            radius={[5, 5, 0, 0]}
            maxBarSize={40}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Weekday pattern
// ---------------------------------------------------------------------------

function WeekdayTooltip({ active, payload }: BaseTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as unknown as WeekdayMetric | undefined;
  if (!datum) return null;
  return (
    <TooltipFrame
      label={datum.label}
      rows={[
        { label: 'Avg revenue / day', value: formatMoneyExact(datum.daily_average), swatch: CHART_COLORS.accent },
        { label: 'Total revenue', value: formatMoney(datum.revenue) },
        { label: 'Occurrences', value: formatNumber(datum.occurrences) },
        { label: 'Share of period', value: `${datum.share_pct.toFixed(1)}%` },
      ]}
    />
  );
}

export function WeekdayBarChart({
  weekdays,
  height = 210,
}: {
  weekdays: WeekdayMetric[];
  height?: number;
}) {
  const reducedMotion = useReducedMotion();
  if (weekdays.length === 0) return <ChartEmpty height={height} />;
  const peak = weekdays.reduce((best, item) =>
    item.daily_average > best.daily_average ? item : best,
  );
  const hasActivity = peak.daily_average > 0;
  return (
    <ChartFrame height={height} label="Average revenue by weekday; peak day is highlighted">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={weekdays} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="1 3" />
          <XAxis
            dataKey="label"
            tick={{ ...TICK_STYLE, fontSize: 10 }}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            interval={0}
            tickMargin={6}
          />
          <YAxis
            width={48}
            tickFormatter={(value: number) => `$${formatCompactNumber(value)}`}
            tick={TICK_STYLE}
            tickLine={RULER_TICK_LINE}
            tickSize={5}
            axisLine={RULER_AXIS_LINE}
            tickCount={4}
          />
          <Tooltip
            cursor={{ fill: 'rgba(127, 169, 255, 0.08)' }}
            content={(props) => <WeekdayTooltip {...(props as unknown as BaseTooltipProps)} />}
          />
          <Bar
            dataKey="daily_average"
            name="Avg revenue per day"
            radius={[5, 5, 0, 0]}
            maxBarSize={34}
            isAnimationActive={!reducedMotion}
            animationDuration={400}
          >
            {weekdays.map((item) => {
              const isPeak = hasActivity && item.weekday === peak.weekday;
              return (
                <Cell
                  key={item.weekday}
                  fill={isPeak ? CHART_COLORS.accent : '#2E2E37'}
                />
              );
            })}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
