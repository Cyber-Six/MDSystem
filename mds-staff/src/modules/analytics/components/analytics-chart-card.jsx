import React, { memo, useState, useCallback, useEffect, useMemo } from 'react';
import {
  AnalyticsBarChart,
  AnalyticsLineChart,
  AnalyticsMultiLineChart,
  AnalyticsStackedAreaChart,
  AnalyticsBoxPlotChart,
  AnalyticsPieChart,
} from './analytics-charts';
import AnalyticsHeatmap from './analytics-heatmap';
import { CHART_TYPE_MAP, exportSingleMetric } from '../analytics-service';

const BAR_PAGINATION_SIZE = 8;
// Box plots whose rows use different units (BP vs °C vs BMI) need a per-row scale;
// on one shared axis the temperature and BMI boxes collapsed into slivers.
const MIXED_UNIT_BOX_PLOTS = new Set(['vital-signs-box-plot']);

/**
 * Analytics Chart Card
 * Consistent card wrapper for each analytics chart with title, total, and loading states.
 */
const REGISTRATION_METRICS = new Set([
  'patient-credential-status', 'patients-by-population', 'patient-population-by-branch', 'patients-by-sex',
  'patients-by-age-group', 'patients-by-program', 'patients-by-department', 'patients-by-position',
  'patients-by-employment-category', 'students-by-type', 'sex-age-group-matrix',
]);

const SCOPE_NOTES = {
  'consultations-by-weekday': 'Total consultations created on each weekday in the selected period.',
  'immunization-coverage': 'Distinct patients per vaccine. A patient can appear in more than one row.',
  'inventory-consumption-trends': 'Medicine issues follow patient filters. Supplies include all issues at the selected branch.',
  'most-consumed-supply': 'Supply issues are branch totals across all patients.',
  'female-reproductive-health': 'Record counts can overlap. Recent periods are measured relative to today.',
};

function SinglePeriod({ dataType, result }) {
  const measures = dataType === 'blood-pressure-trends'
    ? [['Avg systolic (mmHg)', result.values?.[0]], ['Avg diastolic (mmHg)', result.diastolicValues?.[0]]]
    : result.series?.length
      ? result.series.map(entry => [entry.name, entry.values?.[0]])
      : [[dataType === 'bmi-trends' ? 'Average BMI' : 'Consultations', result.values?.[0]]];
  return (
    <div className="space-y-3 py-2 text-xs">
      <p className="text-secondary-500 dark:text-neutral-400">Only one period has records &middot; {result.labels[0]}</p>
      <dl className="grid grid-cols-2 gap-2">
        {measures.map(([name, value]) => (
          <div key={name} className="rounded-md bg-neutral-50 p-3 dark:bg-neutral-700/50">
            <dt>{name}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value == null ? 'N/A' : Number(value).toLocaleString()}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const AnalyticsChartCard = memo(({ dataType, title, data, loading, error, dark, branch, startDate, endDate, groupBy, department, sex, filters, canExport, tutorial }) => {
  const chartType = CHART_TYPE_MAP[dataType] || data?.data?.chartVariant || 'bar';
  const inventory = dataType === 'inventory-report-summary';
  const singlePeriod = ['line', 'multi-line', 'stacked-area'].includes(chartType) && data?.data?.labels?.length === 1;
  const isOralFindingsPrevalence = dataType === 'oral-findings-percentages';
  const isPercentageMetric = String(data?.data?.unit || '').toLowerCase() === 'percentage';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [barPage, setBarPage] = useState(0);

  const handleExport = useCallback(async () => {
    if (!branch || !startDate || !endDate) return;
    setExporting(true);
    setExportError('');
    try {
      await exportSingleMetric(dataType, { branch, startDate, endDate, groupBy, department, sex, ...filters });
    } catch {
      // Previously swallowed silently: the user clicked and nothing happened.
      setExportError('PDF export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  }, [dataType, branch, startDate, endDate, groupBy, department, sex, filters]);

  useEffect(() => {
    if (!exportError) return undefined;
    const timer = setTimeout(() => setExportError(''), 5000);
    return () => clearTimeout(timer);
  }, [exportError]);

  // Transform {labels, values} -> [{name, value}]
  // Guarded: some payloads (e.g. failed/legacy shapes) have no labels array.
  const rawLabels = data?.data?.labels;
  const rawValues = data?.data?.values;
  const rawCounts = data?.data?.rawCounts;
  const denominator = data?.data?.total;
  const fullChartData = useMemo(() => {
    if (!Array.isArray(rawLabels)) return [];
    const values = Array.isArray(rawValues) ? rawValues : [];
    return rawLabels.map((label, i) => ({
      name: label,
      countLabel: rawCounts?.[i] != null && denominator > 0
        ? Number(rawCounts[i]).toLocaleString() + ' of ' + Number(denominator).toLocaleString()
        : undefined,
      value: chartType === 'line' && values[i] == null ? null : Number(values[i]) || 0,
    }));
  }, [rawLabels, rawValues, rawCounts, denominator, chartType]);

  const shouldPaginateBars = chartType === 'bar' && fullChartData.length > BAR_PAGINATION_SIZE;
  const totalBarPages = shouldPaginateBars
    ? Math.max(1, Math.ceil(fullChartData.length / BAR_PAGINATION_SIZE))
    : 1;

  useEffect(() => {
    setBarPage(0);
  }, [dataType, startDate, endDate, groupBy, department, sex, filters]);

  useEffect(() => {
    if (barPage < totalBarPages) return;
    setBarPage(Math.max(0, totalBarPages - 1));
  }, [barPage, totalBarPages]);

  const paginatedChartData = useMemo(() => {
    if (!shouldPaginateBars) return fullChartData;
    const startIndex = barPage * BAR_PAGINATION_SIZE;
    return fullChartData.slice(startIndex, startIndex + BAR_PAGINATION_SIZE);
  }, [shouldPaginateBars, fullChartData, barPage]);

  const showBarPaginationControls = shouldPaginateBars && totalBarPages > 1;

  const handleBarPrev = useCallback(() => {
    setBarPage((prev) => Math.max(0, prev - 1));
  }, []);

  const handleBarNext = useCallback(() => {
    setBarPage((prev) => Math.min(totalBarPages - 1, prev + 1));
  }, [totalBarPages]);

  // Transform multi-series payload -> [{ name, <seriesName>: value, ... }]
  const stackedAreaData = data?.data?.labels && Array.isArray(data?.data?.series)
    ? data.data.labels.map((label, i) => {
        const row = { name: label };
        data.data.series.forEach((entry) => {
          row[entry.name] = entry.values?.[i] || 0;
        });
        return row;
      })
    : [];

  const stackedAreaSeries = Array.isArray(data?.data?.series) ? data.data.series : [];
  const isInventoryTrend = dataType === 'inventory-consumption-trends';
  const multiLineData = isInventoryTrend ? stackedAreaData : data?.data?.labels?.map((label, index) => ({
    name: label,
    Systolic: data.data.values?.[index] ?? null,
    Diastolic: data.data.diastolicValues?.[index] ?? null,
  })) || [];
  const multiLineSeries = isInventoryTrend ? stackedAreaSeries : [
    { key: 'Systolic', name: 'Systolic (mmHg)' },
    { key: 'Diastolic', name: 'Diastolic (mmHg)' },
  ];
  const boxPlotData = Array.isArray(data?.data?.boxPlot) ? data.data.boxPlot : [];
  const chartAriaLabel = `${title || 'Analytics chart'} visualization`;

  const oralFindingsTooltipFormatter = useCallback((value, _seriesName, item) => {
    const finding = item?.payload?.name || 'finding';
    const numericValue = Number(value);
    const percentage = Number.isFinite(numericValue) ? numericValue.toFixed(2) : '0.00';
    return [`${percentage}%`, `Percentage of patients with ${finding}`];
  }, []);

  const hasTotal = data?.data?.total !== null && data?.data?.total !== undefined;
  const total = hasTotal ? Number(data.data.total) || 0 : null;
  const showTotal = !inventory && !singlePeriod && dataType !== 'immunization-coverage' && !loading && !error && total !== null && total > 0 && (!isPercentageMetric || dataType === 'patient-population-by-branch') && !isOralFindingsPrevalence;

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
      {/* Card Header — same uppercase label as the other module panels */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h3 {...tutorial} className="m-0 break-words text-[11px] font-semibold uppercase leading-4 tracking-wide text-secondary-500 dark:text-neutral-400">{inventory ? 'Stock and units issued' : dataType === 'immunization-coverage' ? 'Patients by vaccine (top 10)' : title}</h3>
          {REGISTRATION_METRICS.has(dataType) && <p className="m-0 text-[10px] text-neutral-500">Registered in period</p>}
          {showTotal && (
            <span className="shrink-0 text-[11px] tabular-nums text-secondary-400 dark:text-neutral-500">
              {total.toLocaleString()} total
            </span>
          )}
        </div>
        {/* Per-card export (single metric PDF) */}
        {canExport && !loading && !error && data?.data && (
          <button
            onClick={handleExport}
            disabled={exporting}
            title="Export as PDF"
            aria-label={`Export ${title || 'chart'} as PDF`}
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-400 transition-colors hover:bg-neutral-100 hover:text-secondary-700 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:opacity-50 dark:text-neutral-500 dark:hover:bg-neutral-700 dark:hover:text-neutral-200"
          >
            {exporting ? (
              <span className="animate-spin block h-3.5 w-3.5 border-2 border-current border-t-transparent rounded-full" />
            ) : (
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            )}
          </button>
        )}
      </div>

      {exportError && (
        <div role="alert" className="px-3 py-1 text-[11px] text-error-600 dark:text-error-400 bg-error-50 dark:bg-error-900/20 border-b border-error-100 dark:border-error-800/40">
          {exportError}
        </div>
      )}

      {/* Card Body */}
      <div className="flex flex-1 flex-col justify-center p-3 text-secondary-800 dark:text-neutral-100">
        {loading ? (
          <div className="flex items-center justify-center h-[280px]">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-[280px] text-error-500 dark:text-error-400">
            <svg className="w-8 h-8 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <p className="text-xs">Failed to load data</p>
          </div>
        ) : singlePeriod ? (
          <SinglePeriod dataType={dataType} result={data.data} />
        ) : chartType === 'bar' ? (
          <AnalyticsBarChart
            data={paginatedChartData}
            scaleData={fullChartData}
            isPercentage={isPercentageMetric || isOralFindingsPrevalence}
            tooltipFormatter={isOralFindingsPrevalence ? oralFindingsTooltipFormatter : undefined}
          />
        ) : chartType === 'line' ? (
          <AnalyticsLineChart data={fullChartData} dark={dark} allowDecimals={dataType === 'bmi-trends'} />
        ) : chartType === 'multi-line' ? (
          <AnalyticsMultiLineChart data={multiLineData} series={multiLineSeries} dark={dark} />
        ) : chartType === 'stacked-area' ? (
          <AnalyticsStackedAreaChart data={stackedAreaData} series={stackedAreaSeries} dark={dark} />
        ) : chartType === 'box-plot' ? (
          <AnalyticsBoxPlotChart data={boxPlotData} perRowScale={MIXED_UNIT_BOX_PLOTS.has(dataType)} />
        ) : chartType === 'data-table' ? (
          <div className="mx-auto max-h-[280px] w-full max-w-4xl overflow-auto">
            <p className="mb-2 text-[11px] text-secondary-500 dark:text-neutral-400">
              {inventory
                ? 'Branch totals across all patients. Stock is a current snapshot. Only issues use the selected dates.'
                : 'Compare statistics within each row. Measures use different units.'}
            </p>
            <table className="w-full border-collapse text-xs text-secondary-800 dark:text-neutral-100">
              <thead>
                <tr>
                  <th scope="col" className="sticky top-0 bg-white dark:bg-neutral-800 px-2 py-2 text-left border-b border-neutral-200 dark:border-neutral-700">Measure</th>
                  {(data?.data?.series || []).map((entry) => (
                    <th key={entry.name} scope="col" className="sticky top-0 bg-white dark:bg-neutral-800 px-2 py-2 text-right border-b border-neutral-200 dark:border-neutral-700">{entry.name === 'MedicalSupply' ? 'Supplies' : entry.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(data?.data?.labels || []).map((label, index) => (
                  <tr key={label}>
                    <th scope="row" className="px-2 py-2 text-left font-medium border-b border-neutral-100 dark:border-neutral-700">{label}</th>
                    {(data?.data?.series || []).map((entry) => (
                      <td key={entry.name} className="px-2 py-2 text-right text-sm font-semibold tabular-nums border-b border-neutral-100 dark:border-neutral-700">
                        {entry.values?.[index] == null ? 'N/A' : Number(entry.values[index]).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {inventory && stackedAreaSeries.length === 2 && stackedAreaSeries.every(item => item.values?.[1] === 0) && (
              <p className="mt-3 text-xs text-secondary-600 dark:text-neutral-300">No medicine or supply issues recorded for these dates.</p>
            )}
          </div>
        ) : chartType === 'heatmap' || chartType === 'grouped-bar' ? (
          <AnalyticsHeatmap data={data?.data} dark={dark} variant={chartType} />
        ) : (
          <AnalyticsPieChart
            data={fullChartData}
            isDoughnut={chartType === 'doughnut'}
            dark={dark}
            isPercentage={isPercentageMetric}
          />
        )}

        {!loading && !error && SCOPE_NOTES[dataType] && (
          <p className="mt-2 text-[11px] leading-4 text-secondary-500 dark:text-neutral-400">{SCOPE_NOTES[dataType]}</p>
        )}

        {showBarPaginationControls && (
          <div className="mt-2 flex items-center justify-end gap-2 text-[11px]">
            <button
              onClick={handleBarPrev}
              disabled={barPage === 0}
              className="px-2 py-0.5 rounded border border-neutral-200 dark:border-neutral-600 text-secondary-600 dark:text-neutral-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Prev
            </button>
            <span className="text-secondary-500 dark:text-neutral-400">
              Page {barPage + 1} of {totalBarPages}
            </span>
            <button
              onClick={handleBarNext}
              disabled={barPage >= totalBarPages - 1}
              className="px-2 py-0.5 rounded border border-neutral-200 dark:border-neutral-600 text-secondary-600 dark:text-neutral-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

AnalyticsChartCard.displayName = 'AnalyticsChartCard';

export default AnalyticsChartCard;
