const BaseTemplate = require('../base-template.js');
const pdf = require('../../rendering/pdfkit.js');
const { reportFilename } = require('../../analytics/analytics-pdf-helpers.js');
const { renderAnalyticsReport } = require('../../analytics/analytics-pdf-layout.js');

class StaffReportTemplate extends BaseTemplate {
  static get type() {
    return 'staff-report';
  }

  static get displayName() {
    return 'Staff Analytics Report';
  }

  static get persistToDatabase() {
    return false;
  }

  static getSampleData() {
    return {
      ...super.getSampleData(),
      report: {
        title: 'Monthly Analytics Report',
        subtitle: 'January 2026',
        branch: 'Manila',
        dateRange: {
          startDate: '2026-01-01',
          endDate: '2026-01-31',
        },
        generatedAt: new Date().toISOString(),
      },
      sections: [
        {
          title: 'Consultations by Type',
          chartType: 'pie',
          labels: ['Medical', 'Dental'],
          values: [120, 45],
          summary: 'Total: 165 consultations',
        },
        {
          title: 'Daily Consultations Trend',
          chartType: 'line',
          labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
          values: [38, 42, 45, 40],
          summary: 'Average: 41 consultations per week',
        },
        {
          title: 'Top Diagnoses',
          chartType: 'bar',
          labels: ['URTI', 'Dental Caries', 'Hypertension', 'Allergy', 'Other'],
          values: [45, 32, 28, 20, 40],
          summary: 'Most common: Upper Respiratory Tract Infection',
        },
      ],
      summary: {
        totalPatients: 312,
        newPatients: 45,
        totalConsultations: 165,
        appointmentsCompleted: 142,
        medicineIssued: 523,
      },
    };
  }

  async build() {
    this.doc = pdf.createDocument({
      size: 'letter',
      layout: 'landscape',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      bufferPages: false,
      compress: true,
      info: { Title: this.data.report?.title || 'Analytics Report', Author: 'MDSystem' },
    });
    await renderAnalyticsReport(this.doc, this.data);
    return this;
  }

  // Each page already has its footer when PDFKit flushes it.
  addFooter() {
    return this;
  }

  generateFilename() {
    return reportFilename(this.data.report || {}, this.data.sections);
  }
}

module.exports = StaffReportTemplate;
