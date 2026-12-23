import { timelinePage, timelineWindow, automaticGrouping, reportGrouping, monthRange, rangeError, quickRange } from './timeline';

test('days are inclusive and calendar months start on the first, even across years', () => {
  expect(quickRange('7d', '2026-01-02')).toEqual({ startDate: '2025-12-27', endDate: '2026-01-02' });
  expect(quickRange('1d', '2026-01-02')).toEqual({ startDate: '2026-01-02', endDate: '2026-01-02' });
  expect(quickRange('6m', '2026-03-31')).toEqual({ startDate: '2025-10-01', endDate: '2026-03-31' });
  expect(monthRange(2024, 1).endDate).toBe('2024-02-29');
});

test('quick-range timeline includes every selected period and navigates by its full length', () => {
  const range = quickRange('30d', '2026-01-02');
  const page = timelineWindow('daily', range);
  expect(page.items).toHaveLength(30);
  expect(page.items[0].startDate).toBe(range.startDate);
  expect(page.items[29].endDate).toBe(range.endDate);
  expect(page.previous.endDate).toBe('2025-12-03');
  expect(page.next.startDate).toBe('2026-01-03');
  const fourPeriods = timelineWindow('four-periods', range).items;
  expect(fourPeriods.map(({ startDate, endDate }) => [startDate, endDate])).toEqual([
    ['2025-12-04', '2025-12-10'], ['2025-12-11', '2025-12-18'],
    ['2025-12-19', '2025-12-25'], ['2025-12-26', '2026-01-02'],
  ]);
  const twoWeekPeriods = timelineWindow('biweekly', quickRange('3m', '2026-01-02')).items;
  expect(twoWeekPeriods[0]).toMatchObject({ startDate: '2025-11-01', endDate: '2025-11-14' });
  expect(twoWeekPeriods.at(-1)).toMatchObject({ startDate: '2025-12-27', endDate: '2026-01-02' });
  expect(timelineWindow('whole', range).items).toEqual([expect.objectContaining(range)]);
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
  expect(automaticGrouping(quickRange('1d', today))).toBe('six-hour');
  expect(reportGrouping(quickRange('1d', today), 'auto')).toBe('hourly');
  expect(automaticGrouping(quickRange('7d', today))).toBe('daily');
  expect(automaticGrouping(monthRange(2026, 11))).toBe('weekly');
  expect(automaticGrouping(quickRange('3m', today))).toBe('monthly');
  expect(automaticGrouping(quickRange('6m', today))).toBe('monthly');
  expect(automaticGrouping({ startDate: '2020-01-01', endDate: today })).toBe('yearly');
});

test('timeline pages follow calendar units and include full hours, ISO weeks and leap days', () => {
  const page = unit => timelinePage(unit, '2024-02-29');
  expect(page('hourly').items[23]).toMatchObject({ startDate: '2024-02-29T23:00:00', endDate: '2024-02-29T23:59:59.999' });
  expect(page('six-hour').items.map(({ startDate, endDate }) => [startDate, endDate])).toEqual([
    ['2024-02-29T00:00:00', '2024-02-29T05:59:59.999'],
    ['2024-02-29T06:00:00', '2024-02-29T11:59:59.999'],
    ['2024-02-29T12:00:00', '2024-02-29T17:59:59.999'],
    ['2024-02-29T18:00:00', '2024-02-29T23:59:59.999'],
  ]);
  expect(page('daily').items[3].startDate).toBe('2024-02-29');
  expect(page('weekly').items[5]).toMatchObject({ startDate: '2024-02-26', endDate: '2024-03-03' });
  expect(page('monthly').items[1].endDate).toBe('2024-02-29');
  expect(page('quarterly').items[3].startDate).toBe('2024-10-01');
  expect(page('yearly').items[9].endDate).toBe('2029-12-31');
});
