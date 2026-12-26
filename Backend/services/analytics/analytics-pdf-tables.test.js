const { metricTables, WIDTH } = require('./analytics-pdf-tables');

const counts = { labels: ['Medical', 'Dental'], values: [3, 1], total: 4, showPercentage: true };

test('distribution totals match the population and columns fit the report', () => {
  const [table] = metricTables(counts);
  expect(table.widths.reduce((sum, width) => sum + width, 0)).toBe(WIDTH);
  expect(table.rows.map(row => row.cells)).toEqual([
    ['Medical', '3', '75.0%'], ['Dental', '1', '25.0%'], ['Total', '4', '100.0%'],
  ]);
});

test.each([[3, null], [3, 2]])('omit a misleading total for counts %s and %s', (a, b) => {
  const [table] = metricTables({ ...counts, values: [a, b] });
  expect(table.rows).toHaveLength(2);
  expect(table.rows.some(row => row.total)).toBe(false);
});
