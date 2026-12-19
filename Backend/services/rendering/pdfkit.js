const PDFDocument = require('pdfkit');
const logger = require('../../utils/logger.js');

// Default page settings
const PAGE_SIZES = {
  letter: [612, 792],
  a4: [595.28, 841.89],
  legal: [612, 1008],
};

const DEFAULT_MARGINS = {
  top: 72,
  bottom: 72,
  left: 72,
  right: 72,
};

// Colors
const COLORS = {
  primary: '#292524',
  secondary: '#666666',
  text: '#333333',
  lightGray: '#CCCCCC',
  white: '#FFFFFF',
};

// Font sizes
const FONT_SIZES = {
  title: 18,
  subtitle: 14,
  heading: 12,
  body: 10,
  small: 8,
};

/**
 * Create a new PDF document with default settings
 * @param {object} options - PDFKit options
 * @returns {PDFDocument}
 */
function createDocument(options = {}) {
  const doc = new PDFDocument({
    size: options.size || 'letter',
    margins: options.margins || DEFAULT_MARGINS,
    bufferPages: true,
    autoFirstPage: true,
    ...options,
  });

  // Set default font
  doc.font('Helvetica');

  if (options.branded) {
    const drawStationery = () => {
      const { width, height } = doc.page;
      const inset = width < 500 ? 15 : 24;
      const span = width - 2 * inset;
      doc.save();
      doc.rect(inset, inset, span, height - 2 * inset).lineWidth(0.6).stroke('#d6d3d1');
      for (const y of [inset, height - inset - 6]) {
        doc.rect(inset, y, span, 6).fill('#292524');
        doc.rect(inset, y, span * 0.22, 6).fill('#f4c430');
      }
      // A pale, vector medical cross stays behind the text on every page.
      const unit = width / 12;
      doc.translate(width / 2, height / 2);
      doc.rect(-unit / 2, -1.5 * unit, unit, 3 * unit).fill('#f7f6f4');
      doc.rect(-1.5 * unit, -unit / 2, 3 * unit, unit).fill('#f7f6f4');
      doc.restore();
      // PDFKit reapplies the last fill color when text flows onto another page.
      doc.fillColor(COLORS.text);
    };
    drawStationery();
    doc.on('pageAdded', drawStationery);
  }

  return doc;
}

/**
 * Stream PDF document to HTTP response
 * @param {PDFDocument} doc - The PDF document
 * @param {object} res - Express response object
 * @param {string} filename - Download filename (optional)
 */
function streamToResponse(doc, res, filename = 'document.pdf') {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);

  doc.pipe(res);
  doc.end();
}

/**
 * Stream PDF document for download
 * @param {PDFDocument} doc - The PDF document
 * @param {object} res - Express response object
 * @param {string} filename - Download filename
 */
function downloadToResponse(doc, res, filename = 'document.pdf') {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  doc.pipe(res);
  doc.end();
}

/**
 * Convert PDF document to buffer
 * @param {PDFDocument} doc - The PDF document
 * @returns {Promise<Buffer>}
 */
function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/**
 * Embed an image buffer into the document
 * @param {PDFDocument} doc - The PDF document
 * @param {Buffer} buffer - Image buffer (PNG/JPEG)
 * @param {object} options - Position and size options
 */
function embedImage(doc, buffer, options = {}) {
  const {
    x = doc.x,
    y = doc.y,
    width,
    height,
    fit,
    align = 'center',
  } = options;

  const imgOptions = {};
  if (width) imgOptions.width = width;
  if (height) imgOptions.height = height;
  if (fit) imgOptions.fit = fit;
  if (align) imgOptions.align = align;

  doc.image(buffer, x, y, imgOptions);
  // Text placed after an image must start at the left margin again; otherwise it
  // inherits a stale x and wraps into a narrow column on the right.
  doc.x = doc.page.margins.left;
}

// Keep the institutional identity and the portal mark together on Letter and A5.
function addSchoolHeader(doc) {
  const { width, margins } = doc.page;
  const compact = width < 500;
  const x = margins.left;
  const y = doc.y;
  const w = width - x - margins.right;
  const size = compact ? 34 : 42;
  const gap = compact ? 8 : 14;
  const mark = size * 1.4;
  const left = x + mark + gap;
  const column = w - 2 * (mark + gap);
  doc.image(require.resolve('./tip-logo.jpg'), x, y, { fit: [size, size], align: 'center', valign: 'center' });
  doc.image(require.resolve('./mdsystem-logo.png'), x + w - mark, y - size * 0.21, { width: mark });
  const center = { width: column, align: 'center' };
  doc.font('Helvetica-Bold').fontSize(compact ? 8.5 : 12).fillColor(COLORS.primary)
    .text('TECHNOLOGICAL INSTITUTE OF THE PHILIPPINES', left, y + 1, center);
  doc.font('Helvetica').fontSize(compact ? 7 : 9).fillColor('#57534e')
    .text('363 P. Casal St., Quiapo, Manila', left, doc.y + 2, center);
  doc.font('Helvetica-Bold').fontSize(compact ? 7 : 8.5).fillColor('#155e78')
    .text('MEDICAL AND DENTAL SERVICES', left, doc.y + 4, center);
  const rule = Math.max(doc.y, y + size) + 8;
  doc.rect(x, rule, w, 0.7).fill('#d6d3d1');
  doc.rect(x + w / 2 - 19, rule - 0.5, 38, 1.7).fill('#e4b21b');
  doc.x = x;
  doc.y = rule + (compact ? 8 : 14);
}

/**
 * Add a standard header to the document
 * @param {PDFDocument} doc - The PDF document
 * @param {string} title - Main title
 * @param {string} subtitle - Subtitle (optional)
 * @param {object} options - Additional options
 */
function addHeader(doc, title, subtitle = '', options = {}) {
  const {
    logo,
    clinicName = 'MDSystem Medical Clinic',
    address = '',
    showLine = true,
  } = options;

  const startY = doc.y;

  if (doc.options?.branded && !logo) {
    const x = doc.page.margins.left;
    const w = doc.page.width - x - doc.page.margins.right;
    addSchoolHeader(doc);
    doc.font('Helvetica-Bold').fontSize(19).fillColor(COLORS.primary)
      .text(title, x, doc.y, { width: w, align: 'center' });
    if (subtitle) doc.font('Helvetica').fontSize(10).fillColor('#57534e').text(subtitle, { align: 'center' });
    doc.y += 15;
    doc.x = x;
    return;
  }

  // Logo (if provided)
  if (logo) {
    doc.image(logo, doc.page.margins.left, startY, { width: 50 });
    doc.x = doc.page.margins.left + 60;
  }

  // Clinic name
  doc
    .fontSize(FONT_SIZES.subtitle)
    .fillColor(COLORS.primary)
    .font('Helvetica-Bold')
    .text(clinicName, { align: 'center' });

  // Address
  if (address) {
    doc
      .fontSize(FONT_SIZES.small)
      .fillColor(COLORS.secondary)
      .font('Helvetica')
      .text(address, { align: 'center' });
  }

  doc.moveDown(0.5);

  // Document title
  doc
    .fontSize(FONT_SIZES.title)
    .fillColor(COLORS.primary)
    .font('Helvetica-Bold')
    .text(title, { align: 'center' });

  // Subtitle
  if (subtitle) {
    doc
      .fontSize(FONT_SIZES.body)
      .fillColor(COLORS.secondary)
      .font('Helvetica')
      .text(subtitle, { align: 'center' });
  }

  // Divider line
  if (showLine) {
    doc.moveDown(0.5);
    const lineY = doc.y;
    doc
      .strokeColor(COLORS.lightGray)
      .lineWidth(1)
      .moveTo(doc.page.margins.left, lineY)
      .lineTo(doc.page.width - doc.page.margins.right, lineY)
      .stroke();
  }

  doc.moveDown();
  doc.fillColor(COLORS.text).font('Helvetica');
}

/**
 * Add a footer with page numbers
 * @param {PDFDocument} doc - The PDF document
 * @param {object} options - Footer options
 */
function addFooter(doc, options = {}) {
  const {
    text = '',
    showPageNumbers = true,
    showDate = true,
  } = options;

  const { count, start } = doc.bufferedPageRange();

  for (let i = 0; i < count; i++) {
    doc.switchToPage(start + i);

    const origBottom = doc.page.margins.bottom;
    const footerY = doc.page.height - origBottom + 20;

    // Zero bottom margin so text() at y=footerY cannot trigger a new page
    doc.page.margins.bottom = 0;

    if (text) {
      doc
        .fontSize(FONT_SIZES.small)
        .font('Helvetica')
        .fillColor(COLORS.secondary)
        .text(text, doc.page.margins.left, footerY, {
          width: 200,
          align: 'left',
          lineBreak: false,
        });
    }

    if (showDate) {
      const dateStr = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
      doc
        .fontSize(FONT_SIZES.small)
        .font('Helvetica')
        .fillColor(COLORS.secondary)
        .text(dateStr, 0, footerY, {
          width: doc.page.width,
          align: 'center',
          lineBreak: false,
        });
    }

    if (showPageNumbers && count > 1) {
      doc
        .fontSize(FONT_SIZES.small)
        .font('Helvetica')
        .fillColor(COLORS.secondary)
        .text(
          `Page ${i + 1} of ${count}`,
          doc.page.width - doc.page.margins.right - 100,
          footerY,
          { width: 100, align: 'right', lineBreak: false }
        );
    }

    // Restore margin and cap doc.y so it stays within the content area.
    // This prevents PDFKit from adding a phantom blank page when doc.end() is called.
    doc.page.margins.bottom = origBottom;
    const safeBottom = doc.page.height - origBottom - 2;
    if (doc.y > safeBottom) doc.y = safeBottom;
  }
}

/**
 * Add a section heading
 * @param {PDFDocument} doc - The PDF document
 * @param {string} title - Section title
 */
function addSectionHeading(doc, title) {
  if (doc.options?.branded) {
    if (doc.y + 104 > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const x = doc.page.margins.left;
    const w = doc.page.width - x - doc.page.margins.right;
    const y = doc.y;
    doc.font('Helvetica-Bold').fontSize(11);
    const h = doc.heightOfString(title, { width: w - 22 }) + 12;
    doc.rect(x, y, w, h).fill('#f3f2ef');
    doc.rect(x, y, 3, h).fill('#e4b21b');
    doc.fillColor(COLORS.primary).text(title, x + 11, y + 6, { width: w - 22 });
    doc.x = x;
    doc.y = y + h + 9;
    doc.font('Helvetica').fontSize(FONT_SIZES.body).fillColor(COLORS.text);
    return;
  }
  doc
    .fontSize(FONT_SIZES.heading)
    .fillColor(COLORS.primary)
    .font('Helvetica-Bold')
    .text(title);
  doc.moveDown(0.3);
  doc.font('Helvetica').fillColor(COLORS.text);
}

/**
 * Add a labeled field (label: value)
 * @param {PDFDocument} doc - The PDF document
 * @param {string} label - Field label
 * @param {string} value - Field value
 * @param {object} options - Display options
 */
function addField(doc, label, value, options = {}) {
  const { inline = true, labelWidth = 120 } = options;

  if (inline) {
    if (doc.options?.branded && doc.y + 18 > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const startX = doc.page.margins.left;
    const startY = doc.y;
    const availableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right - labelWidth;

    doc
      .fontSize(FONT_SIZES.body)
      .font('Helvetica-Bold')
      .fillColor(COLORS.secondary)
      .text(`${label}:`, startX, startY, { continued: false, width: labelWidth });

    doc
      .font('Helvetica')
      .fillColor(COLORS.text)
      .text(value || 'N/A', startX + labelWidth, startY, { width: availableWidth });

    // Reset x to left margin so the next field starts correctly
    doc.x = doc.page.margins.left;
    if (doc.options?.branded) doc.y += 3;
  } else {
    doc
      .fontSize(FONT_SIZES.body)
      .font('Helvetica-Bold')
      .fillColor(COLORS.secondary)
      .text(`${label}:`);
    doc
      .font('Helvetica')
      .fillColor(COLORS.text)
      .text(value || 'N/A');
  }
}

/**
 * Add a simple table
 * @param {PDFDocument} doc - The PDF document
 * @param {string[]} headers - Table headers
 * @param {string[][]} rows - Table data rows
 * @param {object} options - Table options
 */
function addTable(doc, headers, rows, options = {}) {
  const {
    columnWidths,
    cellPadding = 5,
    headerBg = COLORS.primary,
    headerColor = COLORS.white,
    borderColor = COLORS.lightGray,
  } = options;

  const startX = doc.x;
  const startY = doc.y;
  const tableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colWidth = columnWidths || headers.map(() => tableWidth / headers.length);

  let currentY = startY;
  let currentX = startX;
  const pageBottom = doc.page.height - doc.page.margins.bottom - 20;

  // Header height grows with wrapped header text (a fixed 20pt let long headers
  // spill over the first data row).
  doc.fontSize(FONT_SIZES.body).font('Helvetica-Bold');
  const headerHeight = headers.reduce((max, header, i) => {
    const h = doc.heightOfString(String(header ?? ''), { width: colWidth[i] - cellPadding * 2 });
    return Math.max(max, h + cellPadding * 2);
  }, 20);

  const drawHeader = () => {
    doc.rect(startX, currentY, tableWidth, headerHeight).fill(headerBg);
    currentX = startX;
    headers.forEach((header, i) => {
      doc
        .fontSize(FONT_SIZES.body)
        .fillColor(headerColor)
        .font('Helvetica-Bold')
        .text(header, currentX + cellPadding, currentY + cellPadding, {
          width: colWidth[i] - cellPadding * 2,
          align: 'left',
        });
      currentX += colWidth[i];
    });
    currentY += headerHeight;
    doc.font('Helvetica').fillColor(COLORS.text);
  };

  // Don't leave a lone header at the bottom of a page.
  if (rows.length > 0 && currentY + headerHeight + 24 > pageBottom) {
    doc.addPage();
    currentY = doc.page.margins.top;
  }
  drawHeader();

  // Data rows
  doc.font('Helvetica').fillColor(COLORS.text);

  rows.forEach((row) => {
    // Calculate dynamic row height based on tallest cell
    let maxCellHeight = 14; // minimum
    row.forEach((cell, i) => {
      const cellText = String(cell || '');
      const cellWidth = colWidth[i] - cellPadding * 2;
      const h = doc.heightOfString(cellText, { width: cellWidth, fontSize: FONT_SIZES.body });
      if (h > maxCellHeight) maxCellHeight = h;
    });
    const rowHeight = maxCellHeight + cellPadding * 2;

    // Page break if row won't fit; repeat the header so the continuation is readable.
    if (currentY + rowHeight > pageBottom) {
      doc.addPage();
      currentY = doc.page.margins.top;
      drawHeader();
    }

    currentX = startX;
    row.forEach((cell, i) => {
      doc
        .fontSize(FONT_SIZES.body)
        .text(String(cell || ''), currentX + cellPadding, currentY + cellPadding, {
          width: colWidth[i] - cellPadding * 2,
          align: 'left',
          lineBreak: true,
        });
      currentX += colWidth[i];
    });

    // Row border
    doc
      .strokeColor(borderColor)
      .lineWidth(0.5)
      .moveTo(startX, currentY + rowHeight)
      .lineTo(startX + tableWidth, currentY + rowHeight)
      .stroke();

    currentY += rowHeight;
  });

  doc.y = currentY + 10;
  // Cell text leaves doc.x at the last column; reset so following text is not
  // squeezed against the right edge (e.g. "Chart Visualization", footer notes).
  doc.x = startX;
}

/**
 * Add signature line
 * @param {PDFDocument} doc - The PDF document
 * @param {string} name - Signer name
 * @param {string} title - Signer title
 * @param {object} options - Options
 */
function addSignatureLine(doc, name, title = '', options = {}) {
  const { x, width = 200, date = true } = options;
  const startX = x || (doc.page.width - width) / 2;

  if (doc.options?.branded && doc.y + 80 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.moveDown(2);
  const lineY = doc.y;

  // Signature line
  doc
    .strokeColor(COLORS.text)
    .lineWidth(1)
    .moveTo(startX, lineY)
    .lineTo(startX + width, lineY)
    .stroke();

  // Name
  doc
    .fontSize(FONT_SIZES.body)
    .font('Helvetica-Bold')
    .fillColor(COLORS.text)
    .text(name, startX, lineY + 5, { width, align: 'center' });

  // Title
  if (title) {
    doc
      .fontSize(FONT_SIZES.small)
      .font('Helvetica')
      .fillColor(COLORS.secondary)
      .text(title, { width, align: 'center' });
  }

  // Date line
  if (date) {
    doc.moveDown(0.5);
    doc
      .fontSize(FONT_SIZES.small)
      .fillColor(COLORS.secondary)
      .text(`Date: _________________`, { width, align: 'center' });
  }
}

module.exports = {
  addSchoolHeader,
  createDocument,
  streamToResponse,
  downloadToResponse,
  toBuffer,
  embedImage,
  addHeader,
  addFooter,
  addSectionHeading,
  addField,
  addTable,
  addSignatureLine,
  PAGE_SIZES,
  DEFAULT_MARGINS,
  COLORS,
  FONT_SIZES,
};
