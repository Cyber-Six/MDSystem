/**
 * @jest-environment node
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AnalyticsHeatmap from './components/analytics-heatmap';
import AnalyticsChartCard from './components/analytics-chart-card';
import AnalyticsSummaryCards from './components/analytics-summary-cards';
import { AnalyticsBoxPlotChart } from './components/analytics-charts';
import { toLocalDateString } from './analytics-service';

jest.mock('../../packages-core-adapter', () => ({ axiosRequest: { get: jest.fn(), post: jest.fn() } }));

describe('analytics regressions', () => {
  it('shows distinct horizontal bars with exact values and an absolute percentage scale', () => {
    const data = { labels: ['Smokers', 'Vape users'], values: [38, 62], unit: 'percentage' };
    const html = renderToStaticMarkup(<AnalyticsChartCard dataType="lifestyle-risks" data={{ data }} />);
    expect(html).toContain('width:38%');
    expect(html).toContain('62%');
    expect(new Set(html.match(/background-color:#[a-f0-9]+/gi)).size).toBe(2);
  });

  it('labels shares without relying on hover', () => {
    const data = { labels: ['Medical', 'Dental'], values: [1, 1] };
    const html = renderToStaticMarkup(<AnalyticsChartCard dataType="consultations-by-type" data={{ data }} />);
    expect(html).toContain('Medical');
    expect(html.match(/50.0%/g)).toHaveLength(2);
  });

  it('can switch to inventory before the batch response arrives', () => {
    expect(() => renderToStaticMarkup(<AnalyticsChartCard dataType="inventory-report-summary" />)).not.toThrow();
  });

  it('displays current stock separately from zero issues without a chart', () => {
    const data = {
      labels: ['Current stock snapshot', 'Units issued in selected period'],
      series: [{ name: 'Medicine', values: [50, 0] }, { name: 'MedicalSupply', values: [8, 0] }],
    };
    const html = renderToStaticMarkup(<AnalyticsChartCard dataType="inventory-report-summary" data={{ data }} />);
    expect(html).toContain('Only issues use the selected dates');
    expect(html).toContain('>50<');
    expect(html.match(/>0</g)).toHaveLength(2);
    expect(html).not.toContain('recharts');
  });

  it('shows exact readings when there is only one period', () => {
    const data = { labels: ['2026-12'], values: [120], diastolicValues: [75] };
    const html = renderToStaticMarkup(<AnalyticsChartCard dataType="blood-pressure-trends" data={{ data }} />);
    expect(html).toContain('Avg systolic');
    expect(html).toContain('>75<');
    expect(html).not.toContain('recharts');
  });

  it('formats dates in local time instead of UTC', () => {
    // 01:30 local on Nov 27 is still Nov 26 in UTC for any UTC+ timezone (e.g. Manila).
    expect(toLocalDateString(new Date(2026, 10, 27, 1, 30))).toBe('2026-11-27');
  });

  it('renders the heatmap with dark-mode classes and honours the requested variant', () => {
    const data = {
      labels: ['17–20', '21–25'],
      series: [{ name: 'Male', values: [2, 0] }, { name: 'Female', values: [3, 1] }],
      total: 6,
      chartVariant: 'grouped-bar',
    };
    const html = renderToStaticMarkup(<AnalyticsHeatmap data={data} variant="heatmap" />);
    expect(html).toContain('<table');
    expect(html).toContain('dark:bg-neutral-800');
    expect(html).toContain('Total: 6');
  });

  it('uses the shared empty-state height for heatmaps without data', () => {
    const html = renderToStaticMarkup(<AnalyticsHeatmap data={{ labels: [], series: [] }} />);
    expect(html).toContain('h-32');
  });

  it('scales mixed-unit box plots per row so small-unit rows stay visible', () => {
    const rows = [
      { name: 'Systolic BP', min: 90, q1: 110, median: 120, q3: 130, max: 160, count: 5 },
      { name: 'Temperature (C)', min: 36, q1: 36.4, median: 36.6, q3: 36.9, max: 38, count: 5 },
    ];
    const shared = renderToStaticMarkup(<AnalyticsBoxPlotChart data={rows} />);
    const perRow = renderToStaticMarkup(<AnalyticsBoxPlotChart data={rows} perRowScale />);
    // Temperature IQR (36.4–36.9) is <1% wide on the shared 36..160 axis but 25% per row.
    expect(shared).not.toContain('width:25%');
    expect(perRow).toContain('width:25%');
    expect(perRow).toContain('Each row is scaled to its own range');
  });

  it('does not crash when a metric payload has no labels array', () => {
    const render = () => renderToStaticMarkup(
      <AnalyticsChartCard dataType="consultations-by-type" title="Consultations" data={{ success: true, data: { total: '4' } }} />
    );
    expect(render).not.toThrow();
    expect(render()).toContain('No data available for this period');
  });

  it('summary cards tolerate missing totals', () => {
    const results = new Map([['consultations-by-type', { success: true, data: {} }]]);
    const html = renderToStaticMarkup(<AnalyticsSummaryCards results={results} />);
    expect(html).toContain('Total Consultations');
    expect(html).toContain('>0<');
  });
});
