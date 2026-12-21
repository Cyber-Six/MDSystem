jest.mock('./analytics-query', () => ({ executeBatchQueries: jest.fn() }));
jest.mock('../rendering/chart', () => ({}));
jest.mock('../rendering/pdfkit', () => ({}));
jest.mock('../doc-generate-module/index', () => ({ generateDocument: jest.fn() }));

const analytics = require('./analytics-query');
const docGen = require('../doc-generate-module/index');
const exporter = require('./analytics-export');

test('selects supported metrics from presets, lists, and default-all requests', () => {
  expect(exporter.resolveDataTypes([], 'consultations')).toEqual(exporter.EXPORT_PRESETS.consultations.dataTypes);
  expect(exporter.resolveDataTypes(['top-diagnoses', 'no-such-metric'])).toEqual(['top-diagnoses']);
  expect(exporter.resolveDataTypes()).toEqual(Object.keys(exporter.EXPORT_META));
  expect(exporter.branchLabel('Both')).toBe('All Branches');
  expect(exporter.branchLabel('QuezonCity')).toBe('Quezon City');
  expect(exporter.branchLabel('Manila')).toBe('Manila');
  expect(exporter.buildFilename('report', null, '2026-01-01', '2026-01-31', 'csv')).toBe('report_all_2026-01-01_to_2026-01-31.csv');
});

test('fetches only successful batches with data', async () => {
  analytics.executeBatchQueries.mockResolvedValue({ good: { success: true, data: { values: [1] } }, failed: { success: false }, empty: { success: true, data: null } });
  await expect(exporter.fetchExportData(['good', 'failed', 'empty'], 'Manila', 'a', 'b', { groupBy: 'weekly' })).resolves.toEqual({ good: { values: [1] } });
  expect(analytics.executeBatchQueries).toHaveBeenCalledWith(['good', 'failed', 'empty'], 'Manila', 'a', 'b', { groupBy: 'weekly' });
});

test('builds a CSV with escaped cells and useful filter metadata', () => {
  const result = exporter.generateCSV({ 'top-diagnoses': { labels: ['Caries, acute', 'Quote "x"'], values: [2, 3], total: 5 } }, { branch: 'Both', startDate: '2026-01-01', endDate: '2026-01-31' });
  expect(result).toContain('# Branch: All Branches');
  expect(result).toContain('Caries, acute');
  expect(result).toContain('"Quote ""x"""');
});

test('PDF sections carry every series of grouped metrics, generic box plots, and effective grouping', async () => {
  docGen.generateDocument.mockResolvedValue({ template: { toBuffer: async () => Buffer.from('pdf') } });
  await exporter.generatePDF({
    'top-diagnoses-by-sex': {
      labels: ['Flu', 'Cold'],
      values: [3, 2],
      series: [{ name: 'Female', values: [3, 2] }, { name: 'Male', values: [1, 4] }],
      total: 10,
    },
    'bmi-by-age-group': {
      labels: ['17–20'],
      values: [21],
      boxPlot: [{ name: '17–20', min: 18, q1: 20, median: 21, q3: 23, max: 30, count: 5 }],
      total: 5,
    },
    'consultations-by-type': { labels: ['Medical'] },
  }, { branch: 'Both', startDate: '2026-01-01', endDate: '2026-01-31', groupBy: 'custom' });

  const [, payload] = docGen.generateDocument.mock.calls[0];
  const grouped = payload.sections.find((section) => section.title === 'Top Diagnoses by Sex (Top 10)');
  expect(grouped.matrix.columnNames).toEqual(['Female', 'Male']);
  expect(grouped.showPercentage).toBe(false);
  const bmi = payload.sections.find((section) => section.title === 'BMI Distribution by Age Group');
  expect(bmi.isBoxPlot).toBe(true);
  expect(bmi.boxPlot).toHaveLength(1);
  // A section without values no longer crashes the export.
  expect(payload.sections.find((section) => section.title.startsWith('Consultations by Service'))).toBeDefined();
  expect(grouped.filterParameters.groupBy).toBe('monthly');
  expect(payload.clinic.address).toBe('Manila & Quezon City Campuses, Philippines');
});

test('exports weekdays in calendar order and separates branch stock from issues', async () => {
  docGen.generateDocument.mockResolvedValue({ template: { toBuffer: async () => Buffer.from('pdf') } });
  await exporter.generatePDF({
    'consultations-by-weekday': { labels: ['Monday', 'Tuesday'], values: [1, 8], total: 9 },
    'inventory-report-summary': {
      labels: ['Current stock snapshot', 'Units issued in selected period'],
      series: [{ name: 'Medicine', values: [50, 0] }, { name: 'MedicalSupply', values: [30, 0] }],
      total: null,
    },
  }, { branch: 'Both', startDate: '2026-12-01', endDate: '2026-12-21' });
  const [, payload] = docGen.generateDocument.mock.calls.at(-1);
  expect(payload.sections[0].labels).toEqual(['Monday', 'Tuesday']);
  expect(payload.sections[1]).toMatchObject({ chartType: 'table', matrix: { showTotal: false } });
});
