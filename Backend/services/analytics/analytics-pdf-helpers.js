const chart = require('../rendering/chart.js');

/**
 * Shared helpers for analytics PDF output (full report template and single-metric PDF).
 */

const REPORT_TIME_ZONE = 'Asia/Manila';

// Most recent periods kept in a trend table/chart. Trends are chronological, so the
// latest periods matter most; a plain slice(0, N) used to drop the newest ones.
const TREND_MAX_ROWS = 24;

// Multi-series metrics whose series overlap (one patient can be in several series,
// or the series are statistics), so a row total would be meaningless.
const SERIES_WITHOUT_TOTAL = new Set([
  'lifestyle-statistics',
  'lifestyle-risks-by-department',
]);

const SERIES_COLORS = [
  '#2196F3', '#F44336', '#4CAF50', '#FF9800', '#9C27B0',
  '#00BCD4', '#795548', '#E91E63', '#607D8B', '#CDDC39',
];

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatPdfNumber(value) {
  const numeric = toNumber(value);
  return Number.isInteger(numeric) ? numeric.toLocaleString('en-US') : numeric.toFixed(2);
}

/**
 * Pick which label indices to show. Trends stay chronological and keep the latest
 * periods; other metrics are ranked by value and cut to maxRows.
 */
function selectRowIndices(result, { isTrend = false, keepOrder = false, maxRows = 10 } = {}) {
  const labels = Array.isArray(result?.labels) ? result.labels : [];
  const values = Array.isArray(result?.values) ? result.values : [];
  let indices = labels.map((_, i) => i);

  if (isTrend) {
    return indices.slice(-TREND_MAX_ROWS);
  }
  if (!keepOrder) {
    indices.sort((a, b) => toNumber(values[b]) - toNumber(values[a]));
  }
  indices = indices.slice(0, maxRows);
  return indices;
}

/**
 * Build a table-ready matrix for multi-series metrics (grouped bar / heatmap / stacked).
 * Previously only series[0] was exported, so e.g. "Top Diagnoses by Sex" showed the
 * first sex only while computing percentages against the combined total.
 *
 * The smaller dimension becomes the columns so the table fits the page width.
 */
function buildSeriesMatrix(dataType, result, { isTrend = false, rowIndices = null } = {}) {
  const allLabels = Array.isArray(result?.labels) ? result.labels.map((l) => String(l ?? '')) : [];
  const series = (Array.isArray(result?.series) ? result.series : [])
    .filter((entry) => entry && Array.isArray(entry.values));
  if (series.length < 2 || allLabels.length === 0) return null;

  const labelIndices = Array.isArray(rowIndices) ? rowIndices : allLabels.map((_, i) => i);
  const labels = labelIndices.map((i) => allLabels[i]);
  const transpose = !isTrend && series.length > labels.length;

  const rowNames = transpose ? series.map((entry) => String(entry.name ?? '')) : labels;
  const columnNames = transpose ? labels : series.map((entry) => String(entry.name ?? ''));
  const rows = rowNames.map((name, r) => ({
    name,
    values: columnNames.map((_, c) => (transpose
      ? toNumber(series[r].values[labelIndices[c]])
      : toNumber(series[c].values[labelIndices[r]]))),
  }));

  return {
    rowNames,
    columnNames,
    rows,
    transposed: transpose,
    showTotal: !SERIES_WITHOUT_TOTAL.has(dataType),
  };
}

/**
 * Convert a series matrix to addTable() input sized to the available width.
 */
function seriesMatrixTable(matrix, { rowHeader = 'Item', tableWidth = 468 } = {}) {
  const headers = ['#', rowHeader, ...matrix.columnNames];
  if (matrix.showTotal) headers.push('Total');

  const rankWidth = 24;
  const dataColumnCount = headers.length - 2;
  const labelWidth = Math.max(110, Math.min(200, Math.round(tableWidth * 0.32)));
  const dataWidth = (tableWidth - rankWidth - labelWidth) / Math.max(1, dataColumnCount);
  const columnWidths = [rankWidth, labelWidth, ...Array(dataColumnCount).fill(dataWidth)];

  const rows = matrix.rows.map((row, index) => {
    const cells = [String(index + 1), row.name, ...row.values.map(formatPdfNumber)];
    if (matrix.showTotal) {
      cells.push(formatPdfNumber(row.values.reduce((sum, value) => sum + value, 0)));
    }
    return cells;
  });

  return { headers, rows, columnWidths };
}

/**
 * Grouped bar chart (or multi-line chart for trends) for a series matrix.
 */
async function generateSeriesChart(matrix, { isTrend = false, ...chartOptions } = {}) {
  const datasets = matrix.columnNames.map((name, c) => {
    const color = SERIES_COLORS[c % SERIES_COLORS.length];
    return {
      label: name,
      data: matrix.rows.map((row) => row.values[c]),
      backgroundColor: color,
      borderColor: color,
      fill: false,
    };
  });

  return isTrend
    ? chart.generateLineChart(matrix.rowNames, datasets, chartOptions)
    : chart.generateBarChart(matrix.rowNames, datasets, chartOptions);
}

function formatGeneratedAt(date = new Date()) {
  return new Date(date).toLocaleString('en-US', {
    timeZone: REPORT_TIME_ZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function clinicAddressFor(branch) {
  if (branch === 'QuezonCity') return 'Quezon City Campus, Philippines';
  if (branch === 'Manila') return 'Manila Campus, Philippines';
  return 'Manila & Quezon City Campuses, Philippines';
}

/**
 * "Generated by" line; avoids printing "undefined undefined" when the staff
 * member has no UsersPersonal name on record.
 */
function generatedByLine(physician) {
  if (!physician) return '';
  const name = [physician.firstName, physician.lastName]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ');
  return name ? `Generated by: ${name}` : '';
}

module.exports = {
  REPORT_TIME_ZONE,
  TREND_MAX_ROWS,
  SERIES_WITHOUT_TOTAL,
  formatPdfNumber,
  selectRowIndices,
  buildSeriesMatrix,
  seriesMatrixTable,
  generateSeriesChart,
  formatGeneratedAt,
  clinicAddressFor,
  generatedByLine,
};
