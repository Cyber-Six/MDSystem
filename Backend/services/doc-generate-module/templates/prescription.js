const fs = require('fs');
const path = require('path');
const BaseTemplate = require('../base-template.js');
const pdf = require('../../rendering/pdfkit.js');

const MARGINS = { top: 24, bottom: 25, left: 25, right: 25 };
const INK = '#172029';
const MUTED = '#455360';
const BODY = 'Helvetica';
const BOLD = 'Helvetica-Bold';
const LINE = 11.5;
const SIZE = 9.5;
const SIGNATURE_WIDTH = 168;
const QR_SIZE = 60;

function field(value) {
  const text = String(value ?? '').trim();
  return /^(unknown|not specified|not provided)$/i.test(text) ? '' : text;
}

function dateLabel(value) {
  if (!field(value)) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? field(value) : date.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

// Cambria is installed on Windows, or can be mounted read-only on the server.
function headerFonts(doc) {
  const dir = process.env.PRESCRIPTION_FONT_DIR ||
    (process.env.WINDIR && path.join(process.env.WINDIR, 'Fonts'));
  if (dir) {
    const regular = path.join(dir, 'cambria.ttc');
    const bold = path.join(dir, 'cambriab.ttf');
    if (fs.existsSync(regular) && fs.existsSync(bold)) {
      doc.registerFont('RxHeader', regular, 'Cambria');
      doc.registerFont('RxHeaderBold', bold);
      return { regular: 'RxHeader', bold: 'RxHeaderBold' };
    }
  }
  return { regular: 'Times-Roman', bold: 'Times-Bold' };
}

class PrescriptionTemplate extends BaseTemplate {
  constructor(options = {}) {
    super({ size: 'A5', margins: MARGINS, ...options });
  }

  static get type() { return 'prescription'; }
  static get displayName() { return 'Prescription'; }
  static get persistToDatabase() { return true; }

  static getSampleData() {
    return {
      ...super.getSampleData(),
      prescription: {
        chiefComplaints: 'Headache, fever for 3 days',
        peFindings: 'BP 120/80, Temp 38.2°C, throat congestion',
        diagnosis: 'Acute Pharyngitis; Upper Respiratory Tract Infection',
        advice: 'Drink plenty of fluids; Get adequate rest; Avoid cold beverages',
        followUpDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        medications: [
          {
            name: 'Amoxicillin 500mg',
            dosage: '1 capsule',
            frequency: '3 times a day',
            duration: '7 days',
            quantity: 21,
            instructions: 'Take after meals',
          },
          {
            name: 'Paracetamol 500mg',
            dosage: '1 tablet',
            frequency: 'Every 4-6 hours as needed',
            duration: 'PRN for fever',
            quantity: 10,
            instructions: 'For fever above 37.5°C',
          },
        ],
        specialInstructions: 'Complete the full course of antibiotics. Return if symptoms persist after 3 days.',
      },
    };
  }

  // Skip the base-class footer (page numbers / clinic name) for this template
  async toBuffer() {
    return pdf.toBuffer(this.doc);
  }
  streamToResponse(res, filename) {
    pdf.streamToResponse(this.doc, res, filename);
  }
  downloadToResponse(res, filename) {
    pdf.downloadToResponse(this.doc, res, filename);
  }

  init() {
    // This letterhead has its own rules and watermark in place of the shared frame.
    this.doc = pdf.createDocument({ ...this.options, branded: false });
    this.header = headerFonts(this.doc);
    this.left = this.doc.page.margins.left;
    this.width = this.doc.page.width - this.left - this.doc.page.margins.right;
    return this;
  }

  async build() {
    this.init();
    const rx = this.data.prescription || {};
    const physician = this.data.physician || {};
    this.issuer = [
      [physician.firstName, physician.lastName].map(field).filter(Boolean).join(' '),
      field(physician.title),
    ].filter(Boolean).join(', ');
    this.credentials = [
      field(physician.licenseNo) && 'License No. ' + field(physician.licenseNo),
      field(physician.ptrNo) && 'PTR No. ' + field(physician.ptrNo),
    ].filter(Boolean);

    this._page();
    this._fields([
      ['Chief complaints', rx.chiefComplaints],
      ['PE findings', rx.peFindings],
      ['Diagnosis', rx.diagnosis],
    ]);
    this._medications(rx.medications || []);
    this._fields([
      ['Special instructions', rx.specialInstructions],
      ['Advice', rx.advice],
      ['Follow-up', dateLabel(rx.followUpDate)],
    ]);
    this._signature(physician.signature);
    return this;
  }

  _rule(y, color = INK, weight = 0.55) {
    this.doc.rect(this.left, y, this.width, weight).fill(color);
  }

  _text(text, x, y, font = BODY, size = SIZE, color = INK) {
    this.doc.font(font).fontSize(size).fillColor(color).text(text, x, y, { lineBreak: false });
  }

  _block(text, x, y, width, font, size, align = 'left') {
    if (!text) return y;
    this.doc.font(font).fontSize(size).fillColor(INK)
      .text(text, x, y, { width, align });
    return this.doc.y;
  }

  _page(continued = false) {
    const { doc, left, width, header } = this;
    if (continued) doc.addPage();
    const { height, margins } = doc.page;
    const top = margins.top;
    const middle = left + width / 2;
    const side = width / 2 - 33;
    const right = left + width;
    doc.save().opacity(0.045).image(require.resolve('../../rendering/mdsystem-logo.png'),
      middle - 82, height / 2 - 82, { width: 164 }).restore();
    doc.image(require.resolve('../../rendering/tip-logo.jpg'), middle - 28, top + 1, { width: 56 });

    let issuerBottom = this._block(this.issuer, left, top, side, header.bold, 13);
    for (const detail of this.credentials) {
      issuerBottom = this._block(detail, left, issuerBottom + 1, side, header.regular, 9);
    }
    let schoolBottom = this._block('Technological Institute\nof the Philippines',
      right - side, top, side, header.bold, 9.6, 'right');
    for (const line of ['Medical and Dental Services', '363 P. Casal St., Quiapo, Manila']) {
      schoolBottom = this._block(line, right - side, schoolBottom, side, header.regular, 8.8, 'right');
    }
    let y = Math.max(issuerBottom, schoolBottom, top + 38) + 5;
    this._rule(y, INK, 0.85);
    const title = continued ? 'Prescription (continued)' : 'Prescription';
    this._block(title, left, y + 5, width - 110, header.bold, 15);
    this._block(dateLabel(this.data.issuedDate), right - 105, y + 9, 105, BOLD, 9.6, 'right');
    y += 26;

    const patient = this.data.patient || {};
    const name = [patient.firstName, patient.middleName, patient.lastName, patient.suffix]
      .map(field).filter(Boolean).join(' ');
    const age = patient.dateOfBirth ? this._calculateAge(patient.dateOfBirth) : Number(field(patient.age));
    const demographics = [Number.isFinite(age) && age > 0 ? age + (age === 1 ? ' year' : ' years') : '',
      age === 0 && patient.dateOfBirth ? 'Under 1 year' : '', field(patient.sex)].filter(Boolean).join('    /    ');
    const infoWidth = demographics ? 114 : 0;
    if (name) {
      this._text('Patient', left, y + 1, BOLD);
      this._text(':', left + 37, y + 1, BOLD);
    }
    const nameBottom = this._block(name, left + 45, y, width - infoWidth - 45, BOLD, 10.5);
    const infoBottom = this._block(demographics, right - infoWidth, y + 1, infoWidth, BODY, SIZE, 'right');
    y = Math.max(nameBottom, infoBottom) + 3;
    this._rule(y);
    this.y = this.bodyTop = y + 7;
    // The signature, credentials and QR always stay together on the final page.
    const measure = (text, font, size) => text
      ? doc.font(font).fontSize(size).heightOfString(text, { width: SIGNATURE_WIDTH }) : 0;
    const details = measure(this.issuer, BOLD, 10) + measure(this.credentials.join('   /   '), BODY, 8);
    this.footerTop = height - margins.bottom - Math.max(QR_SIZE + 6, 42 + details);
    this.bottom = this.footerTop - 9;
  }

  // Pre-wrap each cell so page breaks keep the text under its value column.
  _lines(value, width, font = BODY, size = SIZE) {
    const doc = this.doc.font(font).fontSize(size);
    const lines = [];
    for (const paragraph of field(value).split(/\r?\n/)) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = line ? line + ' ' + word : word;
        if (doc.widthOfString(candidate) <= width) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const ch of word) {
          if (doc.widthOfString(line + ch) > width) {
            lines.push(line);
            line = '';
          }
          line += ch;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  _fields(fields) {
    const colon = this.left + 98;
    const valueX = colon + 8;
    for (const [label, value] of fields) {
      const lines = this._lines(value, this.width - 106);
      if (!lines.length) continue;
      const height = lines.length * LINE;
      if (this.y + height > this.bottom && height <= this.bottom - this.bodyTop) this._page(true);
      for (const [i, line] of lines.entries()) {
        if (this.y + LINE > this.bottom) this._page(true);
        if (!i || this.y === this.bodyTop) {
          this._text(label, this.left, this.y, BOLD);
          this._text(':', colon, this.y, BOLD);
        }
        this._text(line, valueX, this.y);
        this.y += LINE;
      }
      this.y += 2;
    }
  }

  _medications(medications) {
    const meds = medications.filter(m => field(m?.name));
    if (!meds.length) return;
    const has = key => meds.some(m => field(m[key]));
    const dose = [has('dosage') && 'Dose', has('frequency') && 'Frequency'].filter(Boolean);
    const course = [has('duration') && 'Duration', meds.some(m => field(m.qty ?? m.quantity)) && 'Qty'].filter(Boolean);
    const heading = parts => parts.length === 2 ? parts[0] + ' and ' + parts[1].toLowerCase() : parts[0];
    const courseWidth = course.length ? (course.length === 2 ? 82 : 66) : 0;
    const doseWidth = dose.length ? (courseWidth ? 128 : 154) : 0;
    const nameWidth = this.width - doseWidth - courseWidth;
    const columns = [
      { title: 'Medicine', x: this.left + 4, width: nameWidth - 8 },
      { title: heading(dose), x: this.left + nameWidth + 4, width: doseWidth - 8 },
      { title: heading(course), x: this.left + nameWidth + doseWidth + 4, width: courseWidth - 8 },
    ];
    const header = () => {
      this._text('Rx', this.left, this.y, 'Times-BoldItalic', 20);
      this.y += 21;
      this._rule(this.y, INK, 0.8);
      for (const col of columns) {
        if (col.title) this._text(col.title, col.x, this.y + 4, BOLD, 9);
      }
      this.y += 15;
      this._rule(this.y);
    };

    this.y += 3;
    meds.forEach((med, index) => {
      const qty = field(med.qty ?? med.quantity);
      const names = this._lines((index + 1) + '. ' + field(med.name), columns[0].width, BOLD);
      const instructions = this._lines(med.instructions, columns[0].width - 10, BODY, 9);
      const directions = dose.length ? [med.dosage, med.frequency].flatMap(v => this._lines(v, columns[1].width)) : [];
      const duration = course.length ? this._lines(med.duration, columns[2].width) : [];
      if (qty) duration.push(...this._lines(has('duration') ? 'Qty ' + qty : qty, columns[2].width));
      const count = Math.max(names.length + instructions.length, directions.length, duration.length);
      const rowHeight = count * LINE + 8;
      // Keep a normal row intact, and repeat headings for a row longer than a page.
      const required = Math.min(rowHeight, this.bottom - this.bodyTop - 36);
      const newPage = this.y + (index ? 0 : 36) + required > this.bottom;
      if (newPage) this._page(true);
      if (!index || newPage) header();
      this.y += 4;
      for (let i = 0; i < count; i++) {
        if (this.y + LINE + 4 > this.bottom) {
          this._page(true);
          header();
          this.y += 4;
        }
        if (names[i]) this._text(names[i], columns[0].x, this.y, BOLD);
        const instruction = instructions[i - names.length];
        if (instruction) this._text(instruction, columns[0].x + 10, this.y, BODY, 9, MUTED);
        if (directions[i]) this._text(directions[i], columns[1].x, this.y);
        if (duration[i]) this._text(duration[i], columns[2].x, this.y);
        this.y += LINE;
      }
      this.y += 4;
      this._rule(this.y, index === meds.length - 1 ? INK : '#BBC5CC');
    });
    this.y += 8;
  }

  _signature(signature = {}) {
    const { doc, left, width, footerTop: top } = this;
    const qr = this.options.verificationQR;
    const x = left + width - SIGNATURE_WIDTH;
    const line = top + 34;
    if (qr) {
      this._rule(top, MUTED);
      doc.image(qr, left, top + 4, { width: QR_SIZE });
      this._text('Scan to verify', left + QR_SIZE + 4, top + 31, BOLD, 8.5);
    }
    try {
      const ink = signature?.base64;
      if (qr && !ink) throw new Error('The issuing clinician needs a saved signature.');
      const image = ink ? Buffer.from(ink.split(',').pop(), 'base64')
        : signature?.path && fs.existsSync(signature.path) && fs.readFileSync(signature.path);
      if (image) doc.image(image, x, line - 29, { fit: [SIGNATURE_WIDTH, 27], align: 'center', valign: 'bottom' });
    } catch (error) {
      // Legacy unsigned previews may lack a readable image. Issued copies must have one.
      if (qr) throw error;
    }
    doc.rect(x, line, SIGNATURE_WIDTH, 0.6).fill(INK);
    const bottom = this._block(this.issuer, x, line + 4, SIGNATURE_WIDTH, BOLD, 10, 'center');
    this._block(this.credentials.join('   /   '), x, bottom + 2, SIGNATURE_WIDTH, BODY, 8, 'center');
  }
}

module.exports = PrescriptionTemplate;
