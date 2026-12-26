const { formatPdfNumber: number, tableNote } = require('./analytics-pdf-helpers');

const valid = v => v != null && v !== '' && Number.isFinite(Number(v));
const percent = v => valid(v) ? number(v) + '%' : number(null);
const sum = values => values.every(valid) ? values.reduce((s, v) => s + Number(v), 0) : null;
const WIDTH = 708;
const SERIES_PER_PANEL = 5;

function maximum(rows, field) {
  return rows.reduce((max, row) => Math.max(max, Number(row[field]) || 0), 0);
}

function distribution(s) {
  const rates = s.isPercentage;
  const raw = rates && Array.isArray(s.rawCounts);
  const share = !rates && s.showPercentage && s.total > 0;
  const counts = s.values || [];
  const total = sum(counts);
  const additive = !rates && total != null && counts.length === s.labels.length
    && total === s.total && s.dataType !== 'female-reproductive-health';
  const columns = [s.xAxis || 'Category'];
  const widths = [0];
  if (raw) {
    columns.push('Count');
    widths.push(82);
  }
  columns.push(rates ? 'Rate' : s.yAxis || 'Count');
  widths.push(95);
  if (share) {
    columns.push('Share');
    widths.push(76);
  }
  const rows = s.labels.map((label, i) => {
    const value = counts[i];
    const cells = [label];
    if (raw) cells.push(number(s.rawCounts[i]));
    cells.push(rates ? percent(value) : number(value));
    if (share) cells.push(valid(value) ? (100 * value / s.total).toFixed(1) + '%' : number(null));
    return { cells, value, colorIndex: s.dataType === 'consultations-by-type' && /dental/i.test(label) ? 1 : 0 };
  });
  const scale = rates ? 100 : share ? s.total : maximum(rows, 'value');
  columns.push('Distribution');
  widths.push(s.labels.length <= 6 ? 275 : 202);
  widths[0] = WIDTH - widths.slice(1).reduce((a, b) => a + b, 0);
  if (additive) {
    const cells = ['Total', number(total)];
    if (share) cells.push('100.0%');
    rows.push({ cells, total: true });
  }
  return { columns, widths, rows, scale, chart: 'bar', percentageScale: rates || share };
}

function statistics(s) {
  const fields = ['min', 'q1', 'median', 'q3', 'max', 'count'];
  const rows = s.boxPlot.map(item => ({
    cells: [item.name, ...fields.map(key => number(item[key]))],
    box: fields.slice(0, 5).map(key => item[key]),
  }));
  const independent = s.dataType === 'vital-signs-box-plot';
  const domain = rows.reduce(([low, high], row) => [
    valid(row.box[0]) ? Math.min(low, row.box[0]) : low,
    valid(row.box[4]) ? Math.max(high, row.box[4]) : high,
  ], [Infinity, -Infinity]);
  return {
    columns: [s.xAxis || 'Measure', 'Min', 'Q1', 'Median', 'Q3', 'Max', 'n', 'Distribution'],
    widths: [168, 56, 56, 62, 56, 56, 52, 202],
    rows, independent, domain, chart: 'box',
    note: independent ? 'Each row uses its own minimum and maximum. The box spans Q1 to Q3 and the line marks the median.'
      : 'All groups share the same scale. The box spans Q1 to Q3 and the line marks the median.',
  };
}

function seriesTables(s) {
  const trend = s.isTrend || s.isBP || s.chartType === 'line';
  const matrix = s.matrix;
  const names = matrix?.columnNames || (s.isBP ? ['Systolic (mmHg)', 'Diastolic (mmHg)'] : [s.yAxis || 'Value']);
  const source = matrix?.rows || s.labels.map((name, i) => ({
    name, values: s.isBP ? [s.values[i], s.diastolicValues?.[i]] : [s.values[i]],
  }));
  const totals = matrix?.showTotal && names.length > 1;
  const stacked = totals && !trend && names.length <= 3;
  const campus = stacked && ['consultations-by-program', 'consultations-by-department'].includes(s.dataType);
  const mixed = s.chartType === 'table';
  const chart = trend ? 'line' : mixed ? null : stacked ? 'stack' : 'heat';
  const rowSums = source.map(row => sum(row.values));
  const additive = s.total != null && sum(rowSums) === s.total
    && (totals || ['consultation-trends', 'appointments-accommodated-trends'].includes(s.dataType));
  const share = campus && additive && s.total > 0;
  const scale = source.reduce((max, row, i) => stacked ? Math.max(max, rowSums[i] || 0)
    : row.values.reduce((m, v) => Math.max(m, Number(v) || 0), max), 0);
  const panels = [];
  for (let start = 0; start < names.length; start += SERIES_PER_PANEL) {
    const end = Math.min(names.length, start + SERIES_PER_PANEL);
    const subset = names.slice(start, end);
    const showTotal = totals && end === names.length;
    const columns = [matrix?.transposed ? 'Series' : s.xAxis || 'Period', ...subset];
    const widths = [0, ...subset.map(() => Math.min(132, Math.floor(408 / subset.length)))];
    if (showTotal) {
      columns.push(names.length > subset.length ? 'All series' : 'Total');
      widths.push(80);
    }
    if (share) {
      columns.push('Share');
      widths.push(62);
    }
    if (stacked) {
      columns.push(campus ? 'Visits by campus' : 'Distribution');
      widths.push(campus ? 144 : 160);
      widths.fill(76, 1, 1 + subset.length);
    }
    widths[0] = WIDTH - widths.slice(1).reduce((a, b) => a + b, 0);
    const rows = source.map((row, i) => {
      const values = row.values.slice(start, end);
      const cells = [row.name, ...values.map(number)];
      if (showTotal) cells.push(number(rowSums[i]));
      if (share) cells.push((100 * rowSums[i] / s.total).toFixed(1) + '%');
      return { cells, values };
    });
    if (additive && source.length) {
      const cells = ['Total', ...subset.map((_, i) => number(sum(source.map(row => row.values[start + i]))))];
      if (showTotal) cells.push(number(s.total));
      if (share) cells.push('100.0%');
      rows.push({ cells, total: true });
    }
    const notes = [];
    if (names.length > subset.length) notes.push('Series ' + (start + 1) + ' to ' + end + ' of ' + names.length + '.');
    if (mixed) notes.push(tableNote(s.dataType));
    if (chart === 'heat') notes.push('Darker cells indicate higher counts across this metric.');
    panels.push({ columns, widths, rows, scale, chart, series: subset, note: notes.join(' '), numbered: campus });
  }
  return panels;
}

function metricTables(section) {
  if (!section.labels?.length) return [{ columns: [], widths: [], rows: [] }];
  if (section.boxPlot?.length) return [statistics(section)];
  if (section.matrix || section.isTrend || section.isBP || section.chartType === 'line') return seriesTables(section);
  return [distribution(section)];
}

module.exports = { metricTables, valid, WIDTH };
