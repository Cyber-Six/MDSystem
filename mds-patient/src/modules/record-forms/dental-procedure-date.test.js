import { formatProcedureDateInput, getProcedureDateInput, getProcedureDatePayload } from './dental-procedure-date';

test.each([undefined, {}, { month: '', day: '' }])('round-trips an unknown date (%j)', input => {
  const payload = getProcedureDatePayload(input);
  expect(payload).toEqual({ procedureMonth: null, procedureDate: null });
  expect(getProcedureDateInput(payload)).toEqual({ month: '', day: '' });
  expect(formatProcedureDateInput(input)).toBe('');
});

test('round-trips a month without inventing a day', () => {
  const payload = getProcedureDatePayload({ month: '2025-10', day: '' });
  expect(payload).toEqual({ procedureMonth: '2025-10', procedureDate: null });
  expect(getProcedureDateInput(payload)).toEqual({ month: '2025-10', day: '' });
});

test('keeps precision for old and new full dates', () => {
  const input = getProcedureDateInput({ procedureDate: '2024-02-29T00:00:00.000Z' });
  expect(getProcedureDatePayload(input)).toEqual({ procedureMonth: null, procedureDate: '2024-02-29' });
});

test.each([{ day: '12' }, { month: '2025' }, { month: '2025-00' }, { month: '2025-02', day: '29' }])(
  'rejects incomplete or nonexistent dates (%j)', (input) => expect(getProcedureDatePayload(input)).toBeNull(),
);
