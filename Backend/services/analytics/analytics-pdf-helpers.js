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

// Draw directly in PDFKit when the native canvas or PNG encoder is unavailable.
// Row numbers refer to the ranked table immediately above the chart.
function drawFallbackChart(doc, { title, labels, values, matrix, diastolicValues }) {
  const rows = matrix ? matrix.rows.map(row => row.values.map(toNumber))
    : labels.map((_, index) => diastolicValues
      ? [toNumber(values[index]), toNumber(diastolicValues[index])]
      : [toNumber(values[index])]);
  if (!rows.length) {
    doc.fontSize(9).text('No data to chart.');
    return;
  }

  const series = matrix?.columnNames || (diastolicValues ? ['Systolic', 'Diastolic'] : []);
  const height = 196 + Math.ceil(series.length / 3) * 14;
  const { margins, width } = doc.page;
  if (doc.y + height > doc.page.height - margins.bottom - 20) doc.addPage();
  const left = margins.left + 50;
  const top = doc.y + 24;
  const plotWidth = width - margins.right - left;
  const groupWidth = plotWidth / rows.length;
  const low = Math.min(0, ...rows.flat());
  const high = Math.max(0, ...rows.flat());
  const range = high - low || 1;
  const y = value => top + 130 * (1 - (value - low) / range);
  const color = index => SERIES_COLORS[index % SERIES_COLORS.length];
  doc.save().font('Helvetica-Bold').fontSize(10).fillColor('#263849')
    .text(title, margins.left, top - 20, { width: plotWidth + 50, height: 13, ellipsis: true });
  doc.font('Helvetica').fontSize(8);
  for (let tick = 0; tick <= 4; tick++) {
    const value = low + range * tick / 4;
    doc.fillColor('#425466').text(formatPdfNumber(value), margins.left, y(value) - 4,
      { width: 46, align: 'right', lineBreak: false });
    doc.moveTo(left, y(value)).lineTo(left + plotWidth, y(value)).stroke('#DCE3EA');
  }
  rows.forEach((row, index) => {
    const x = left + index * groupWidth;
    const barWidth = groupWidth * 0.8 / row.length;
    row.forEach((value, column) => {
      doc.rect(x + groupWidth * 0.1 + column * barWidth, Math.min(y(value), y(0)),
        barWidth, Math.abs(y(value) - y(0))).fill(color(column));
    });
    doc.fillColor('#425466').text(String(index + 1), x, top + 135,
      { width: groupWidth, align: 'center', lineBreak: false });
  });
  doc.text('Table row', left, top + 148, { width: plotWidth, align: 'center' });
  series.forEach((name, index) => {
    const x = left + index % 3 * plotWidth / 3;
    const legendY = top + 162 + Math.floor(index / 3) * 14;
    doc.rect(x, legendY, 8, 8).fill(color(index));
    doc.fillColor('#263849').text(name, x + 12, legendY,
      { width: plotWidth / 3 - 16, height: 11, ellipsis: true });
  });
  doc.restore();
  doc.x = margins.left;
  doc.y = top - 24 + height;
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
  drawFallbackChart,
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
