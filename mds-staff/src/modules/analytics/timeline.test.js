import { timelinePage, automaticGrouping, monthRange, rangeError, quickRange } from './timeline';

test('days are inclusive and calendar months start on the first, even across years', () => {
  expect(quickRange('7d', '2026-01-02')).toEqual({ startDate: '2025-12-27', endDate: '2026-01-02' });
  expect(quickRange('6m', '2026-03-31')).toEqual({ startDate: '2025-10-01', endDate: '2026-03-31' });
  expect(quickRange('ytd', '2026-03-31').startDate).toBe('2026-01-01');
  expect(monthRange(2024, 1).endDate).toBe('2024-02-29');
});

test('rejects incomplete, invalid, reversed and oversized custom windows', () => {
  const startDate = '2026-01-01';
  for (const endDate of ['', '2026-02-29', '2025-12-31', '2037-01-01']) {
    expect(rangeError({ startDate, endDate })).toBeTruthy();
  }
  expect(rangeError({ startDate, endDate: startDate })).toBe('');
});

test('automatic grouping adapts without modifying the window', () => {
  const today = '2026-12-21';
  expect(automaticGrouping(monthRange(2026, 11))).toBe('daily');
  expect(automaticGrouping(quickRange('3m', today))).toBe('weekly');
  expect(automaticGrouping(quickRange('6m', today))).toBe('monthly');
  expect(automaticGrouping({ startDate: '2020-01-01', endDate: today })).toBe('yearly');
});

test('timeline pages follow calendar units and include full hours, ISO weeks and leap days', () => {
  const page = unit => timelinePage(unit, '2024-02-29');
  expect(page('hourly').items[23]).toMatchObject({ startDate: '2024-02-29T23:00:00', endDate: '2024-02-29T23:59:59.999' });
  expect(page('daily').items[3].startDate).toBe('2024-02-29');
  expect(page('weekly').items[5]).toMatchObject({ startDate: '2024-02-26', endDate: '2024-03-03' });
  expect(page('monthly').items[1].endDate).toBe('2024-02-29');
  expect(page('quarterly').items[3].startDate).toBe('2024-10-01');
  expect(page('yearly').items[9].endDate).toBe('2029-12-31');
});
