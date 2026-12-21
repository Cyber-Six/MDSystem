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
  'inventory-report-summary',
  'inventory-consumption-trends',
  'lifestyle-statistics',
  'lifestyle-risks-by-department',
]);

const SERIES_COLORS = [
  '#2875CD', '#0D9488', '#D97706', '#8854CF', '#DB526A',
  '#0891B2', '#62932C', '#CA5C29', '#6366F1', '#B4438A',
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
  const columnNames = transpose ? labels : series.map((entry) =>
    dataType === 'inventory-report-summary' && entry.name === 'MedicalSupply' ? 'Supplies' : String(entry.name ?? ''));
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

// Draw vector graphics in both PDFs. No platform-specific canvas or PNG codec.
function drawAnalyticsChart(doc, section) {
  const { title, chartType, matrix, diastolicValues, boxPlot, isPercentage, dataType } = section;
  const labels = matrix?.rowNames || section.labels || [];
  const values = (section.values || []).map(toNumber);
  const total = values.reduce((sum, n) => sum + n, 0);
  const series = matrix?.columnNames || (diastolicValues ? ['Systolic (mmHg)', 'Diastolic (mmHg)'] : []);
  const trend = section.isTrend || chartType === 'line' || diastolicValues;
  const split = !boxPlot?.length && ['pie', 'doughnut'].includes(chartType) && labels.length <= 6 && total > 0;
  const color = i => SERIES_COLORS[i % SERIES_COLORS.length];
  const { margins, width } = doc.page;
  const left = margins.left;
  const w = width - left - margins.right;
  const ink = '#263849';
  const track = '#E8EEF4';
  const text = (label, x, y, size, align = 'left', fill = ink) =>
    doc.fillColor(fill).text(String(label), x, y, { width: size, height: 12, ellipsis: true, align });
  const line = (x, y, x2, y2, stroke, weight = 1) =>
    doc.lineWidth(weight).moveTo(x, y).lineTo(x2, y2).stroke(stroke);

  // Repeat the title for a chart that moves to a new page.
  function panel(height, draw) {
    if (doc.y + height + 50 > doc.page.height - margins.bottom) doc.addPage();
    const top = doc.y + 24;
    doc.save().font('Helvetica-Bold').fontSize(10);
    text(title, left, top - 19, w);
    doc.font('Helvetica').fontSize(8);
    draw(top);
    doc.restore();
    doc.x = left;
    doc.y = top + height + 6;
  }

  // The data table already gives the exact reading. One period cannot show a trend.
  if (!labels.length || (trend && labels.length === 1)) return;
  if (trend) {
    const rows = matrix ? matrix.rows.map(row => row.values) : labels.map((_, i) =>
      diastolicValues ? [section.values[i], diastolicValues[i]] : [section.values[i]]);
    const max = Math.max(1, ...rows.flat().map(toNumber));
    const steps = Math.min(4, Math.ceil(max));
    const step = Math.ceil(max / steps);
    const columns = Math.min(3, series.length || 1);
    panel(150 + Math.ceil(series.length / columns) * 15, top => {
      const plot = w - 78;
      const x = i => left + 46 + plot * (rows.length === 1 ? 0.5 : i / (rows.length - 1));
      const y = v => top + 118 - 112 * v / (steps * step);
      for (let i = 0; i <= steps; i++) {
        const at = y(i * step);
        text(formatPdfNumber(i * step), left, at - 4, 36, 'right');
        line(left + 42, at, left + w - 28, at, track);
      }
      const ticks = Math.min(rows.length, Math.floor(plot / 68) + 1);
      for (let i = 0; i < ticks; i++) {
        const index = Math.round(i * (rows.length - 1) / Math.max(1, ticks - 1));
        text(labels[index], x(index) - 32, top + 126, 64, 'center');
      }
      rows[0].forEach((_, c) => {
        let previous;
        rows.forEach((row, i) => {
          if (row[c] == null || !Number.isFinite(Number(row[c]))) {
            previous = null;
            return;
          }
          const point = [x(i), y(row[c])];
          if (previous) line(...previous, ...point, color(c), 1.8);
          doc.circle(...point, 2.5).fill(color(c));
          previous = point;
        });
      });
      series.forEach((name, i) => {
        const sx = left + i % columns * w / columns;
        const sy = top + 146 + Math.floor(i / columns) * 15;
        doc.circle(sx + 4, sy + 4, 3).fill(color(i));
        text(name, sx + 12, sy, w / columns - 14);
      });
    });
  } else if (matrix) {
    const max = Math.max(1, ...matrix.rows.flatMap(row => row.values));
    const cell = (w - 132) / series.length;
    for (let offset = 0; offset < labels.length; offset += 22) {
      const rows = matrix.rows.slice(offset, offset + 22);
      panel(18 + rows.length * 18, top => {
        const x = i => left + 132 + cell * i;
        series.forEach((name, i) => text(name, x(i), top, cell - 2, 'center'));
        rows.forEach((row, r) => {
          const y = top + 15 + r * 18;
          text(row.name, left, y + 4, 128);
          row.values.forEach((n, c) => {
            const level = Math.ceil(n / max * 4);
            const shade = [track, '#C5E9E5', '#81CFC7', '#187D79', '#115954'][level];
            doc.rect(x(c), y, cell - 2, 16).fill(shade);
            text(formatPdfNumber(n), x(c), y + 4, cell - 2, 'center', level >= 3 ? '#FFFFFF' : ink);
          });
        });
      });
    }
  } else if (split) {
    panel(124, top => {
      const cx = left + 80;
      const cy = top + 60;
      let angle = -Math.PI / 2;
      labels.forEach((label, i) => {
        const end = angle + values[i] / total * Math.PI * 2;
        if (end > angle) doc.arc(cx, cy, 55, angle, end).lineTo(cx, cy).closePath().fill(color(i));
        angle = end;
        const y = cy - labels.length * 9 + i * 18;
        doc.circle(left + 166, y + 4, 4).fill(color(i));
        text(label, left + 178, y, w - 280);
        const share = isPercentage ? values[i] : values[i] / total * 100;
        text((isPercentage ? '' : formatPdfNumber(values[i]) + '   /   ') + share.toFixed(1) + '%',
          left + w - 100, y, 94, 'right');
      });
      if (chartType === 'doughnut') doc.circle(cx, cy, 34).fill('#FFFFFF');
    });
  } else if (boxPlot?.length) {
    const mixed = dataType === 'vital-signs-box-plot';
    const min = Math.min(...boxPlot.map(item => item.min));
    const max = Math.max(...boxPlot.map(item => item.max));
    panel(18 + boxPlot.length * 20, top => {
      text(mixed ? 'Range per vital sign' : 'Shared range', left, top, 150);
      text('Median', left + w - 60, top, 60, 'right');
      boxPlot.forEach((item, i) => {
        const lo = mixed ? item.min : min;
        const hi = mixed ? item.max : max;
        const x = n => left + 145 + (w - 212) * (hi > lo ? (n - lo) / (hi - lo) : 0.5);
        const y = top + 24 + i * 20;
        text(item.name, left, y - 4, 138);
        if (item.median == null) return;
        line(x(item.min), y, x(item.max), y, ink);
        for (const n of [item.min, item.max]) line(x(n), y - 3, x(n), y + 3, ink);
        doc.rect(x(item.q1), y - 5, x(item.q3) - x(item.q1), 10).fill('#81CFC7');
        line(x(item.median), y - 6, x(item.median), y + 6, ink, 2);
        text(formatPdfNumber(item.median), left + w - 60, y - 4, 60, 'right');
      });
    });
  } else {
    const max = isPercentage ? 100 : Math.max(1, ...values);
    const span = w - 230;
    panel(labels.length * 19, top => {
      labels.forEach((label, i) => {
        const y = top + i * 19;
        const n = values[i] || 0;
        text(label, left, y, 158);
        doc.roundedRect(left + 166, y, span, 8, 4).fill(track);
        const length = span * Math.min(1, n / max);
        if (length > 0) doc.roundedRect(left + 166, y, length, 8, Math.min(4, length / 2)).fill(color(i));
        text(formatPdfNumber(n) + (isPercentage ? '%' : ''), left + w - 62, y, 62, 'right');
      });
    });
  }
}

function tableNote(dataType) {
  return dataType === 'inventory-report-summary'
    ? 'Branch totals across all patients. Stock is a current snapshot. Only issues use the selected dates.'
    : 'Measures use different units. Compare statistics within each row.';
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
  drawAnalyticsChart,
  tableNote,
  REPORT_TIME_ZONE,
  TREND_MAX_ROWS,
  SERIES_WITHOUT_TOTAL,
  formatPdfNumber,
  selectRowIndices,
  buildSeriesMatrix,
  seriesMatrixTable,
  formatGeneratedAt,
  clinicAddressFor,
  generatedByLine,
};
