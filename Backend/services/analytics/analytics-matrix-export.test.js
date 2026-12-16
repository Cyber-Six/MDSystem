jest.mock('./analytics-query', () => ({ getRecordedDepartmentOptions: jest.fn(), executeBatchQueries: jest.fn() }));
jest.mock('exceljs', () => ({ Workbook: jest.fn(() => ({ addWorksheet: jest.fn(() => ({ columns: [], addRow: jest.fn(() => ({ eachCell: jest.fn() })), getRow: jest.fn(() => ({ eachCell: jest.fn() })), mergeCells: jest.fn() })), xlsx: { writeBuffer: jest.fn().mockResolvedValue(Buffer.from('xlsx')) } })) }));

const analytics = require('./analytics-query');
const matrix = require('./analytics-matrix-export');

beforeEach(() => {
  jest.clearAllMocks();
  analytics.getRecordedDepartmentOptions.mockResolvedValue(['Nursing']);
  analytics.executeBatchQueries.mockResolvedValue({ 'patients-by-sex': { success: true, data: { labels: ['Patient'], values: [4], total: 4, chartContext: { title: 'Population', datasetContext: 'patientPopulation' } } } });
});

test('builds department-age-sex matrix cells and includes a flat export view', async () => {
  const data = await matrix.buildMatrixData({ branch: 'Manila', startDate: '2026-01-01', endDate: '2026-01-31', department: 'Nursing', ageGroup: '21-25', sex: 'Male' }, ['patients-by-sex']);
  expect(data.departments).toEqual(['Nursing']);
  expect(Object.keys(data.structured).length).toBeGreaterThan(0);
  expect([...data.flatRecords.values()].flat()).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'TOTAL', department: 'Nursing', sex: 'Male', value: 4 })]));
  expect(analytics.executeBatchQueries).toHaveBeenCalledTimes(1);
  expect(analytics.getRecordedDepartmentOptions).toHaveBeenCalledWith('Manila');
});

test('matrix includes older and unknown ages so no patient group is dropped', () => {
  expect(matrix.AGE_GROUP_COLUMNS.map((age) => age.label)).toEqual(['Under 17', '17–20', '21–25', '26–30', '31–40', '41+', 'Unknown age']);
});

test('population-independent metrics run once and are not multiplied across age × sex cells', async () => {
  analytics.executeBatchQueries.mockImplementation(async (metrics) => {
    const out = {};
    for (const metric of metrics) {
      if (metric === 'most-consumed-supply') {
        out[metric] = { success: true, data: { labels: ['Gauze'], values: [7], total: 7 } };
      } else if (metric === 'consultations-by-type') {
        out[metric] = { success: true, data: { labels: ['Medical'], values: [1], total: 1 } };
      }
    }
    return out;
  });

  const data = await matrix.buildMatrixData(
    { branch: 'Both', startDate: '2026-01-01', endDate: '2026-01-31', department: 'Nursing' },
    ['most-consumed-supply', 'consultations-by-type']
  );

  const supplyRow = data.structured.Inventory['most-consumed-supply'].Nursing[0];
  expect(supplyRow.grandTotal).toBe(7);
  expect(supplyRow.totalMale).toBeNull();
  // 7 age groups × 3 sex groups = 21 cell queries for patient metrics, plus 1 for supply.
  expect(analytics.executeBatchQueries).toHaveBeenCalledTimes(22);
  const consultRow = data.structured.Consultations['consultations-by-type'].Nursing[0];
  expect(consultRow.grandTotal).toBe(21);
});

test('non-additive metrics keep per-cell values but never sum into totals', async () => {
  analytics.executeBatchQueries.mockResolvedValue({
    'lifestyle-statistics': { success: true, data: {
      labels: ['Cigarettes/Day'],
      values: [4],
      series: [{ name: 'Mean', values: [4] }, { name: 'Median', values: [3] }, { name: 'Mode', values: [2] }],
      total: 10,
    } },
  });

  const data = await matrix.buildMatrixData(
    { branch: 'Both', startDate: '2026-01-01', endDate: '2026-01-31', department: 'Nursing' },
    ['lifestyle-statistics']
  );

  const rows = data.structured['Lifestyle & Allergies']['lifestyle-statistics'].Nursing;
  expect(rows.map((row) => row.label)).toEqual([
    'Cigarettes/Day — Mean', 'Cigarettes/Day — Median', 'Cigarettes/Day — Mode',
  ]);
  expect(rows[0].cells['17to20_male']).toBe(4);
  expect(rows.every((row) => row.grandTotal === null)).toBe(true);
  expect(data.summaryRows[0].totalValue).toBeNull();
});

test('handles failed or unknown metrics as an empty structured export', async () => {
  analytics.executeBatchQueries.mockResolvedValue({});
  const data = await matrix.buildMatrixData({}, ['unknown-metric']);
  expect(data.structured).toEqual({});
  expect(data.summaryRows).toBeDefined();
});

test('matrix scopes every query to the selected program and employee department', async () => {
  const data = await matrix.buildMatrixData({
    population: 'All', programId: '4', departmentId: '4', branch: 'Both',
    startDate: '2026-01-01', endDate: '2026-01-31', ageGroup: '21-25', sex: 'Male',
  }, ['patients-by-sex']);
  expect(analytics.getRecordedDepartmentOptions).not.toHaveBeenCalled();
  expect(analytics.executeBatchQueries).toHaveBeenCalledTimes(1);
  expect(analytics.executeBatchQueries).toHaveBeenCalledWith(
    ['patients-by-sex'], 'Both', '2026-01-01', '2026-01-31',
    { population: 'All', programId: '4', departmentId: '4', ageGroup: '21-25', sex: 'Male' },
  );
  expect([...data.flatRecords.values()].flat()).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: 'TOTAL', value: 4 }),
  ]));
});
