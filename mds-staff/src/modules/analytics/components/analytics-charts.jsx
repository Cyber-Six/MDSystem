import React, { memo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend,
  LineChart, Line, AreaChart, Area,
} from 'recharts';

// ── Theme Colors ─────────────────────────────────────────────────────────────

const CHART_COLORS = [
  '#F1C526', '#2563eb', '#10b981', '#ef4444', '#8b5cf6',
  '#06b6d4', '#f59e0b', '#6366f1', '#ec4899', '#14b8a6',
];

// Recharts measures the container after mount; starting from -1x-1 logs a size warning
// for every chart. A real initial size avoids that until the first measurement lands.
const CHART_INITIAL_SIZE = { width: 320, height: 280 };

const DARK_GRID = '#404040';
const LIGHT_GRID = '#e5e7eb';

// ── Truncate text to max words with ellipsis ─────────────────────────────────

const truncateText = (text, maxWords = 2, maxChars = 20) => {
  const str = String(text);
  const words = str.split(' ');
  let result = words.length > maxWords ? words.slice(0, maxWords).join(' ') : str;
  if (result.length > maxChars) {
    result = result.substring(0, maxChars);
  }
  return result.length < str.length ? result.trim() + '...' : result;
};

// ── Shared tooltip style ─────────────────────────────────────────────────────

// The --tooltip-bg/--tooltip-border CSS variables were never defined anywhere, so
// tooltips stayed white with light text in dark mode. Resolve colours explicitly.
const getTooltipStyle = (dark = false) => ({
  backgroundColor: dark ? '#171717' : '#ffffff',
  border: `1px solid ${dark ? '#404040' : '#e5e7eb'}`,
  borderRadius: '8px',
  fontSize: '12px',
  padding: '8px 12px',
  color: dark ? '#e5e5e5' : '#1f2937',
});

const getTooltipLabelStyle = (dark = false) => ({ color: dark ? '#e5e5e5' : '#1f2937' });

// Pie slices below this share get no outside label (labels overlapped badly);
// their values remain available in the tooltip and legend.
const PIE_LABEL_MIN_PERCENT = 0.05;

// ── Bar Chart ────────────────────────────────────────────────────────────────

const AnalyticsBarChart = memo(({
  data,
  dark = false,
  tooltipFormatter,
  tooltipLabelFormatter,
  allowDecimals = false,
  isPercentage = false,
}) => {
  if (!data?.length) return <EmptyState />;

  const defaultTooltipFormatter = (value, seriesName) => {
    if (!isPercentage) return [value, seriesName];
    const numericValue = Number(value);
    const percentage = Number.isFinite(numericValue) ? numericValue.toFixed(2) : '0.00';
    return [`${percentage}%`, seriesName || 'Percentage'];
  };

  const percentageTickFormatter = (value) => {
    if (!isPercentage) return value;
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return '0%';
    return `${numericValue}%`;
  };

  return (
    <ResponsiveContainer width="100%" height={280} initialDimension={CHART_INITIAL_SIZE}>
      <BarChart data={data} margin={{ top: 4, right: 16, left: -8, bottom: 6 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={dark ? DARK_GRID : LIGHT_GRID} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          tickFormatter={(value) => truncateText(value, 2, 18)}
          axisLine={false}
          tickLine={false}
          interval={0}
          angle={-35}
          textAnchor="end"
          height={64}
        />
        <YAxis
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          axisLine={false}
          tickLine={false}
          allowDecimals={allowDecimals}
          tickFormatter={percentageTickFormatter}
          domain={isPercentage ? [0, 100] : undefined}
        />
        <Tooltip
          contentStyle={getTooltipStyle(dark)}
          labelStyle={getTooltipLabelStyle(dark)}
          cursor={{ fill: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' }}
          formatter={tooltipFormatter || defaultTooltipFormatter}
          labelFormatter={tooltipLabelFormatter}
        />
        {/* Single series → one color. A different color per bar implied meaning that wasn't there. */}
        <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={48} fill={CHART_COLORS[0]} />
      </BarChart>
    </ResponsiveContainer>
  );
});

// ── Line Chart ───────────────────────────────────────────────────────────────

const AnalyticsLineChart = memo(({ data, dark = false }) => {
  if (!data?.length) return <EmptyState />;

  return (
    <ResponsiveContainer width="100%" height={280} initialDimension={CHART_INITIAL_SIZE}>
      <LineChart data={data} margin={{ top: 4, right: 16, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={dark ? DARK_GRID : LIGHT_GRID} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          axisLine={false}
          tickLine={false}
          allowDecimals
        />
        <Tooltip contentStyle={getTooltipStyle(dark)} labelStyle={getTooltipLabelStyle(dark)} />
        <Line
          type="linear"
          dataKey="value"
          connectNulls={false}
          stroke="#F1C526"
          strokeWidth={2}
          dot={{ fill: '#F1C526', r: 3 }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
});

const AnalyticsMultiLineChart = memo(({ data, series, dark = false }) => {
  if (!data?.length || !series?.length) return <EmptyState />;
  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 4, right: 16, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={dark ? DARK_GRID : LIGHT_GRID} />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={getTooltipStyle(dark)} labelStyle={getTooltipLabelStyle(dark)} />
        <Legend iconSize={10} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
        {series.map((entry, index) => <Line key={entry.key || entry.name} type="linear" dataKey={entry.key || entry.name} name={entry.name} stroke={CHART_COLORS[index % CHART_COLORS.length]} dot={false} connectNulls={false} />)}
      </LineChart>
    </ResponsiveContainer>
  );
});

// ── Stacked Area Chart ──────────────────────────────────────────────────────

const AnalyticsStackedAreaChart = memo(({ data, series = [], dark = false }) => {
  if (!data?.length || !series?.length) return <EmptyState />;

  return (
    <ResponsiveContainer width="100%" height={280} initialDimension={CHART_INITIAL_SIZE}>
      <AreaChart data={data} margin={{ top: 4, right: 16, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={dark ? DARK_GRID : LIGHT_GRID} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: dark ? '#a3a3a3' : '#6b7280' }}
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
        />
        <Tooltip contentStyle={getTooltipStyle(dark)} labelStyle={getTooltipLabelStyle(dark)} />
        <Legend iconSize={10} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
        {series.map((entry, index) => (
          <Area
            key={entry.name}
            type="monotone"
            dataKey={entry.name}
            stackId="stack"
            stroke={CHART_COLORS[index % CHART_COLORS.length]}
            fill={CHART_COLORS[index % CHART_COLORS.length]}
            fillOpacity={0.35}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
});

// ── Box Plot (custom renderer) ──────────────────────────────────────────────

const AnalyticsBoxPlotChart = memo(({ data, perRowScale = false }) => {
  if (!data?.length) return <EmptyState />;

  const allMins = data.map((item) => Number(item.min)).filter(Number.isFinite);
  const allMaxs = data.map((item) => Number(item.max)).filter(Number.isFinite);

  if (allMins.length === 0 || allMaxs.length === 0) return <EmptyState />;

  const globalMin = Math.min(...allMins);
  const globalMax = Math.max(...allMaxs);

  // perRowScale: each row spans its own min..max (rows in different units).
  const scaleFor = (item) => {
    const min = perRowScale ? Number(item.min) : globalMin;
    const max = perRowScale ? Number(item.max) : globalMax;
    const safeMin = Number.isFinite(min) ? min : globalMin;
    const range = (Number.isFinite(max) ? max : globalMax) - safeMin || 1;
    return (value) => Math.min(100, Math.max(0, ((Number(value) - safeMin) / range) * 100));
  };
  const formatValue = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

  return (
    <div className="h-[280px] overflow-y-auto pr-1">
      {perRowScale ? (
        <p className="text-[10px] text-secondary-400 dark:text-neutral-500 mb-2">
          Each row is scaled to its own range (different units).
        </p>
      ) : (
        <div className="flex justify-between text-[10px] text-secondary-400 dark:text-neutral-500 mb-2">
          <span>{formatValue(globalMin)}</span>
          <span>{formatValue(globalMax)}</span>
        </div>
      )}

      <div className="space-y-4">
        {data.map((item) => {
          const toPercent = scaleFor(item);
          return (
          <div key={item.name} className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-secondary-500 dark:text-neutral-400">
              <span className="font-medium truncate pr-2">{item.name}</span>
              <span className="text-[10px]">n={item.count || 0}</span>
            </div>

            <div className="relative h-8">
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-neutral-200 dark:bg-neutral-700" />

              {/* whisker */}
              <div
                className="absolute top-1/2 -translate-y-1/2 h-px bg-neutral-500 dark:bg-neutral-300"
                style={{
                  left: `${toPercent(item.min)}%`,
                  width: `${Math.max(toPercent(item.max) - toPercent(item.min), 0.8)}%`,
                }}
              />

              {/* box (Q1-Q3) */}
              <div
                className="absolute top-1/2 -translate-y-1/2 h-5 rounded-sm border border-primary-600/70 bg-primary-500/25"
                style={{
                  left: `${toPercent(item.q1)}%`,
                  width: `${Math.max(toPercent(item.q3) - toPercent(item.q1), 1)}%`,
                }}
              />

              {/* median */}
              <div
                className="absolute top-1/2 -translate-y-1/2 w-px h-6 bg-primary-700 dark:bg-primary-300"
                style={{ left: `${toPercent(item.median)}%` }}
              />

              {/* min/max dots */}
              <div
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-neutral-500 dark:bg-neutral-300"
                style={{ left: `${toPercent(item.min)}%` }}
              />
              <div
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-neutral-500 dark:bg-neutral-300"
                style={{ left: `${toPercent(item.max)}%` }}
              />
            </div>

            <div className="grid grid-cols-5 gap-1 text-[10px] text-secondary-400 dark:text-neutral-500">
              <span>Min {formatValue(item.min)}</span>
              <span>Q1 {formatValue(item.q1)}</span>
              <span>Med {formatValue(item.median)}</span>
              <span>Q3 {formatValue(item.q3)}</span>
              <span>Max {formatValue(item.max)}</span>
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
});

// ── Pie / Doughnut Chart ─────────────────────────────────────────────────────

const AnalyticsPieChart = memo(({ data, isDoughnut = false, dark = false, isPercentage = false }) => {
  if (!data?.length) return <EmptyState />;

  // Number() guards against string counts concatenating ("0" + "12" + …).
  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  if (total <= 0) return <EmptyState />;

  return (
    <ResponsiveContainer width="100%" height={280} initialDimension={CHART_INITIAL_SIZE}>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="50%"
          innerRadius={isDoughnut ? 55 : 0}
          outerRadius={95}
          paddingAngle={isDoughnut ? 3 : 1}
          dataKey="value"
          nameKey="name"
          label={({ name, percent }) => (percent >= PIE_LABEL_MIN_PERCENT ? `${name} (${(percent * 100).toFixed(0)}%)` : '')}
          labelLine={false}
          style={{ fontSize: 11 }}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={getTooltipStyle(dark)}
          itemStyle={getTooltipLabelStyle(dark)}
          formatter={(value, name) => (isPercentage
            // Values are already percentages (e.g. population split) – don't call them counts.
            ? [`${Number(value).toFixed(2)}%`, name]
            : [`${Number(value).toLocaleString()} (${((Number(value) / total) * 100).toFixed(1)}%)`, name])}
        />
        <Legend
          iconSize={10}
          wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
});

// ── Empty State ──────────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex h-32 flex-col items-center justify-center text-secondary-400 dark:text-neutral-500">
      <svg className="mb-1.5 h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
      <p className="text-xs">No data available for this period</p>
    </div>
  );
}

// ── Exports ──────────────────────────────────────────────────────────────────

AnalyticsBarChart.displayName = 'AnalyticsBarChart';
AnalyticsLineChart.displayName = 'AnalyticsLineChart';
AnalyticsStackedAreaChart.displayName = 'AnalyticsStackedAreaChart';
AnalyticsBoxPlotChart.displayName = 'AnalyticsBoxPlotChart';
AnalyticsPieChart.displayName = 'AnalyticsPieChart';

export {
  AnalyticsBarChart,
  AnalyticsLineChart,
  AnalyticsMultiLineChart,
  AnalyticsStackedAreaChart,
  AnalyticsBoxPlotChart,
  AnalyticsPieChart,
  CHART_COLORS,
};
