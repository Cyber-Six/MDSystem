const { setImmediate: yieldToServer } = require('node:timers/promises');
const { formatGeneratedAt, generatedByLine, formatPdfNumber: number } = require('./analytics-pdf-helpers');
const { metricTables, valid, WIDTH } = require('./analytics-pdf-tables');

const LEFT = 42;
const RIGHT = LEFT + WIDTH;
const BOTTOM = 548;
const NUMBER_WIDTH = 34;
const NAVY = '#122D42';
const BLUE = '#17648D';
const MUTED = '#466276';
const PALE = '#E7F2F8';
const RULE = '#BFD2DD';
const WHITE = '#FFFFFF';
const COLORS = [BLUE, '#117E78', '#A05A13', '#7051A1', '#B13F66'];
const FONT = 'Helvetica';
const BOLD = 'Helvetica-Bold';
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function dateLabel(range) {
  if (!range?.startDate || !range.endDate) return '';
  const { startDate, endDate } = range;
  const day = dateFormat.format(new Date(startDate.slice(0, 10)));
  if (startDate.length > 10) return day + '   ' + startDate.slice(11, 16) + ' - ' + endDate.slice(11, 16);
  return startDate === endDate ? day : day + ' to ' + dateFormat.format(new Date(endDate));
}

function filterLine(report) {
  const f = report.filters || {};
  const fields = [
    ['Population', f.population], ['Program ID', f.programId], ['Department ID', f.departmentId],
    ['Position ID', f.positionId], ['Department', f.department], ['Sex', f.sex], ['Age group', f.ageGroup],
  ];
  const applied = fields.filter(([, value]) => value && value !== 'All').map(([key, value]) => key + ' ' + value);
  return [report.branch || 'All Branches', ...applied].join('    /    ');
}

function rule(doc, x, y, end, color = RULE, width = 0.6) {
  doc.moveTo(x, y).lineTo(end, y).lineWidth(width).stroke(color);
}

function line(doc, text, x, y, size = 10, color = NAVY, font = FONT, right = false) {
  doc.font(font).fontSize(size).fillColor(color);
  if (right) x -= doc.widthOfString(text);
  doc.text(text, x, y, { lineBreak: false });
}

// Measure once with the same font and size used for drawing, including unbroken catalog labels.
function wrap(doc, value, width, size, font = FONT) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ') || '\u2014';
  doc.font(font).fontSize(size);
  if (doc.widthOfString(text) <= width) return [text];
  const lines = [];
  let current = '';
  for (const word of text.split(' ')) {
    const next = current ? current + ' ' + word : word;
    if (doc.widthOfString(next) <= width) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    for (const char of word) {
      if (doc.widthOfString(current + char) > width) {
        lines.push(current);
        current = '';
      }
      current += char;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function measure(doc, cells, table, header = false, total = false) {
  const font = header || total ? BOLD : FONT;
  const spacious = table.chart === 'bar' && table.rows.length <= 7;
  const size = spacious ? (header ? 10 : 12) : (header ? 9 : 10);
  const leading = size + 2;
  const lines = cells.map((text, i) => {
    const gutter = i === 0 && table.numbered ? NUMBER_WIDTH : 0;
    return wrap(doc, text, table.widths[i] - 18 - gutter, size, font);
  });
  const minHeight = spacious ? (header ? 34 : 40) : (header ? 28 : 22);
  const height = Math.max(minHeight, leading * Math.max(1, ...lines.map(cell => cell.length)) + 10);
  return { lines, height, font, size, leading };
}

function planTable(doc, section, table, scope) {
  const title = wrap(doc, section.title, 492, 19, BOLD);
  const filters = wrap(doc, scope, WIDTH, 10);
  const note = table.note ? wrap(doc, table.note, WIDTH, 9) : [];
  const header = measure(doc, table.columns, table, true);
  const chartHeight = table.chart === 'line' ? 126 : 0;
  const top = 84 + title.length * 22 + filters.length * 13 + note.length * 12;
  const capacity = BOTTOM - top - chartHeight - header.height;
  if (capacity < 60) throw new Error('Analytics headings exceed the page height');
  const pages = [];
  let used = 0;
  function nextPage() {
    pages.push({ section, table, title, filters, note, header, top, chartHeight, rows: [] });
    used = 0;
  }
  nextPage();
  for (let i = 0; i < table.rows.length; i++) {
    const row = table.rows[i];
    const layout = measure(doc, row.cells, table, false, row.total);
    const reserve = table.rows[i + 1]?.total ? measure(doc, table.rows[i + 1].cells, table, false, true).height : 0;
    if (used && used + layout.height + reserve > capacity) nextPage();
    // Extremely long names can exceed an entire page. Print values once, then wrap the rest.
    const maxLines = Math.max(1, Math.floor((capacity - 10 - reserve) / layout.leading));
    while (layout.lines[0].length > maxLines) {
      const part = layout.lines[0].splice(0, maxLines);
      pages.at(-1).rows.push({ ...layout, lines: [part], height: part.length * layout.leading + 10 });
      nextPage();
      layout.height = layout.lines[0].length * layout.leading + 10;
    }
    pages.at(-1).rows.push({ ...layout, row, index: i });
    used += layout.height;
  }
  // Avoid stranding just one or two records on the last page of a long table.
  if (pages.length > 1) {
    const previous = pages.at(-2).rows;
    const last = pages.at(-1).rows;
    while (last.length < 4 && previous.length > 4 && previous.at(-1).row && last[0].row) {
      const height = previous.at(-1).height;
      if (used + height > capacity) break;
      last.unshift(previous.pop());
      used += height;
    }
  }
  return pages;
}

function drawBar(doc, table, row, x, y, width) {
  const values = table.chart === 'stack' ? row.values : [row.value];
  if (!values.every(valid)) return;
  const height = table.chart === 'bar' && table.rows.length <= 7 ? 12 : 8;
  const top = y - height / 2;
  doc.rect(x, top, width, height).fill('#E0EAF0');
  if (!table.scale) return;
  let offset = 0;
  values.forEach((value, i) => {
    const w = Math.min(width - offset, width * Math.max(Number(value), 0) / table.scale);
    if (w > 0) doc.rect(x + offset, top, w, height).fill(COLORS[row.colorIndex ?? i]);
    offset += w;
  });
}

function drawBox(doc, table, row, x, y, width) {
  if (!row.box.every(valid)) return;
  const [low, high] = table.independent ? [row.box[0], row.box[4]] : table.domain;
  const [min, q1, median, q3, max] = row.box.map(v => x + (high > low ? (v - low) / (high - low) : 0.5) * width);
  rule(doc, min, y, max, BLUE, 1);
  doc.rect(q1, y - 5, q3 - q1, 10).fillAndStroke('#ABD8E9', BLUE);
  for (const v of [min, max, median]) doc.rect(v - 0.75, y - 6, 1.5, 12).fill(NAVY);
}

function drawTrend(doc, page) {
  const { table, top } = page;
  const rows = page.rows.filter(item => item.row && !item.row.total);
  if (!rows.length) return;
  const x = LEFT + 66;
  const width = WIDTH - 78;
  const max = table.scale || 1;
  const bottom = top + 93;
  for (const ratio of [0, 0.5, 1]) {
    const y = bottom - ratio * 86;
    rule(doc, x, y, x + width);
    line(doc, number(max * ratio), x - 10, y - 4, 8.5, MUTED, FONT, true);
  }
  const position = i => x + (rows.length === 1 ? width / 2 : width * i / (rows.length - 1));
  table.series.forEach((_, col) => {
    let previous;
    rows.forEach(({ row }, i) => {
      const v = row.values[col];
      if (!valid(v)) {
        previous = null;
        return;
      }
      const px = position(i);
      const py = bottom - 86 * v / max;
      if (previous) doc.moveTo(...previous).lineTo(px, py).lineWidth(1.6).stroke(COLORS[col]);
      doc.circle(px, py, 2.4).fill(COLORS[col]);
      previous = [px, py];
    });
  });
  // Anchor ticks to the matching rows. The table supplies the complete dates.
  const step = Math.max(1, Math.ceil((rows.length - 1) / 5));
  rows.forEach(({ lines }, i) => {
    if (i % step && i !== rows.length - 1) return;
    if (i && i !== rows.length - 1 && i + step > rows.length - 1) return;
    const text = lines[0][0];
    doc.font(FONT).fontSize(8.5);
    const w = doc.widthOfString(text);
    if (w <= 96) line(doc, text, Math.min(RIGHT - w, position(i) - w / 2), bottom + 9, 8.5, MUTED);
  });
}

function drawRow(doc, table, item, y, header = false) {
  const { row, height, lines, size, font, index, leading } = item;
  const total = row?.total;
  const color = header ? WHITE : NAVY;
  if (header || total || index % 2 === 1) {
    doc.rect(LEFT, y, WIDTH, height).fill(header ? NAVY : total ? PALE : '#F2F7FA');
  }
  if (total) rule(doc, LEFT, y, RIGHT, BLUE, 1);
  let x = LEFT;
  table.widths.forEach((width, i) => {
    const last = i === table.widths.length - 1;
    const center = y + height / 2;
    const numbered = i === 0 && table.numbered;
    if (numbered && (header || (row && !total))) {
      line(doc, header ? 'No.' : String(index + 1), x + NUMBER_WIDTH, center - 4, 9, header ? WHITE : MUTED, font, true);
    }
    if (row && !total && table.chart === 'heat' && i > 0 && i <= row.values.length && table.scale) {
      const level = Math.ceil(4 * row.values[i - 1] / table.scale);
      if (level > 0) doc.rect(x + 2, y + 2, width - 4, height - 4).fill(['', '#E9F5FA', '#CEE7F4', '#A5D5EB', '#78BAD9'][level]);
    }
    if (header && i > 0 && i <= table.series?.length && ['stack', 'line'].includes(table.chart)) {
      doc.rect(x + 2, y + height - 4, width - 4, 4).fill(COLORS[i - 1]);
    }
    if (header && last && table.percentageScale) {
      line(doc, '0%', x + 10, center - 4, 9, WHITE, BOLD);
      line(doc, '50%', x + width / 2 - 9, center - 4, 9, WHITE, BOLD);
      line(doc, '100%', x + width - 10, center - 4, 9, WHITE, BOLD, true);
    } else if (lines[i]) {
      const alignRight = i > 0 && !(last && ['stack', 'bar', 'box'].includes(table.chart));
      const startY = y + (height - lines[i].length * leading) / 2 + 2;
      const startX = alignRight ? x + width - 9 : x + 9 + (numbered ? NUMBER_WIDTH : 0);
      lines[i].forEach((value, j) => line(doc, value, startX, startY + j * leading, size, color, font, alignRight));
    } else if (row && !total && last) {
      if (table.chart === 'box') drawBox(doc, table, row, x + 10, center, width - 20);
      if (table.chart === 'bar' || table.chart === 'stack') drawBar(doc, table, row, x + 10, center, width - 20);
    }
    x += width;
  });
}

function drawPage(doc, page, context, pageNumber, pageCount) {
  const { section, table, title, filters, note, header, top, chartHeight, rows } = page;
  const { clinic, date, generated, author } = context;
  doc.rect(0, 0, 792, 51).fill(NAVY);
  doc.rect(LEFT, 17, 4, 17).fill('#F6C224');
  line(doc, clinic, LEFT + 14, 20, 13, WHITE, BOLD);
  line(doc, 'MDSystem    /    Clinical analytics    /    Internal use', RIGHT, 21, 10, WHITE, FONT, true);
  line(doc, date, RIGHT, 74, 11, BLUE, BOLD, true);
  let y = 70;
  for (const value of title) {
    line(doc, value, LEFT, y, 19, NAVY, BOLD);
    y += 22;
  }
  y += 4;
  for (const value of filters) {
    line(doc, value, LEFT, y, 10, MUTED);
    y += 13;
  }
  for (const value of note) {
    line(doc, value, LEFT, y, 9, MUTED);
    y += 12;
  }
  if (!rows.length) {
    rule(doc, LEFT, top, RIGHT);
    line(doc, 'No records match the selected dates and filters.', LEFT, top + 22, 11, MUTED);
  } else {
    if (chartHeight) drawTrend(doc, page);
    y = top + chartHeight;
    drawRow(doc, table, header, y, true);
    y += header.height;
    for (const item of rows) {
      drawRow(doc, table, item, y);
      y += item.height;
    }
    rule(doc, LEFT, y, RIGHT);
    const records = rows.filter(item => item.row && !item.row.total);
    const totalRows = table.rows.length - Number(!!table.rows.at(-1)?.total);
    if (records.length && records.length < totalRows) {
      const label = 'Rows ' + (records[0].index + 1) + ' to ' + (records.at(-1).index + 1) + ' of ' + totalRows;
      line(doc, label, LEFT, y + 7, 8.5, BLUE, BOLD);
    }
    if (section.total != null && !table.rows.at(-1)?.total) {
      line(doc, 'Source records   ' + number(section.total), RIGHT, y + 7, 8.5, MUTED, FONT, true);
    }
  }
  rule(doc, LEFT, 570, RIGHT);
  line(doc, generated, LEFT, 583, 8.5, MUTED);
  author.forEach((value, i) => line(doc, value, RIGHT - 102, 583 + 10 * (i - (author.length - 1) / 2), 8.5, MUTED, FONT, true));
  line(doc, 'Page ' + pageNumber + ' of ' + pageCount, RIGHT, 583, 8.5, NAVY, BOLD, true);
}

function scopeFor(section, report) {
  const stock = ['inventory-report-summary', 'most-consumed-supply'].includes(section.dataType);
  const parts = [stock ? report.branch : filterLine(report)];
  if (section.dataType === 'inventory-consumption-trends') parts.push('Patient filters apply only to medicine');
  const group = section.filterParameters?.groupBy;
  if (group && section.isTrend) parts.push('Grouped ' + group);
  if (['top-diagnoses', 'most-consumed-medicine', 'most-consumed-supply', 'dental-procedures',
    'oral-findings-percentages'].includes(section.dataType)) parts.push('Top 10');
  if (section.dataType === 'diagnoses-by-age-group') parts.push('Top 8 diagnoses');
  if (section.dataType === 'diagnoses-sex-age') parts.push('Top 6 diagnoses');
  return parts.filter(Boolean).join('    /    ');
}

function overview(report, sections, summary) {
  const rows = sections.map(s => ({
    cells: [s.title, s.labels.length ? number(s.total) : 'No data', String(s.firstPage)],
  }));
  if (!rows.length) {
    for (const [name, value] of Object.entries(summary || {})) {
      rows.push({ cells: [name.replace(/([a-z])([A-Z])/g, '$1 $2'), String(value), ''] });
    }
  }
  return {
    section: { title: report.title || 'Analytics report' },
    table: { columns: ['Metric', 'Source records', 'Page'], widths: [456, 162, 90], rows },
  };
}

async function renderAnalyticsReport(doc, data) {
  const { report = {}, sections = [], physician, clinic, summary } = data;
  const author = generatedByLine(physician);
  const context = {
    clinic: clinic?.name || 'TIP Medical-Dental Services',
    date: dateLabel(report.dateRange),
    generated: 'Generated ' + formatGeneratedAt(report.generatedAt) + ' PHT',
    author: author ? wrap(doc, author, 340, 8.5) : [],
  };
  const pages = [];
  const entries = [];
  // Plan page numbers before drawing so completed PDFKit pages can be compressed and released immediately.
  for (const section of sections) {
    entries.push({ title: section.title, labels: section.labels || [], total: section.total, firstPage: pages.length + 1 });
    for (const table of metricTables(section)) {
      pages.push(...planTable(doc, section, table, scopeFor(section, report)));
    }
  }
  if (sections.length !== 1) {
    const index = overview(report, entries, summary);
    const firstPages = planTable(doc, index.section, index.table, filterLine(report));
    for (const page of firstPages) {
      for (const item of page.rows) {
        if (item.lines[2]?.[0]) item.lines[2][0] = String(Number(item.lines[2][0]) + firstPages.length);
      }
    }
    pages.unshift(...firstPages);
  }
  for (let i = 0; i < pages.length; i++) {
    if (i) doc.addPage();
    if (!i || pages[i].section !== pages[i - 1].section) doc.outline.addItem(pages[i].section.title);
    drawPage(doc, pages[i], context, i + 1, pages.length);
    // Let staff requests progress even during long reports.
    if (i % 3 === 2) await yieldToServer();
  }
}

module.exports = { renderAnalyticsReport };
