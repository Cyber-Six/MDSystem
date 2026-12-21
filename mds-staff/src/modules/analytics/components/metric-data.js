import { CHART_TYPE_MAP } from '../analytics-service';

/**
 * True when a loaded metric has something to draw. Loading / errored metrics count as
 * "has data" so their card still renders its spinner or error. The page uses this to
 * collect empty metrics into one compact row instead of a grid of blank 280px cards.
 */
export function hasMetricData(dataType, result) {
  if (!result || result.error || !result.data) return true;
  const payload = result.data;
  const chartType = CHART_TYPE_MAP[dataType] || payload.chartVariant || 'bar';
  const labels = Array.isArray(payload.labels) ? payload.labels : [];
  const series = Array.isArray(payload.series) ? payload.series : [];

  if (dataType === 'consultations-by-weekday' && payload.total === 0) return false;
  if (payload.unit === 'percentage' && payload.total === 0) return false;
  if (chartType === 'box-plot') return Array.isArray(payload.boxPlot) && payload.boxPlot.length > 0;
  if (chartType === 'heatmap' || chartType === 'grouped-bar' || chartType === 'stacked-area') {
    return labels.length > 0 && series.length > 0;
  }
  if (chartType === 'pie' || chartType === 'doughnut') {
    const values = Array.isArray(payload.values) ? payload.values : [];
    return labels.length > 0 && values.some((value) => (Number(value) || 0) > 0);
  }
  return labels.length > 0;
}
