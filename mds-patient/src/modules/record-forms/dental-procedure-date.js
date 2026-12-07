export const PROCEDURE_DATE_ERROR = 'Enter a valid date for each selected dental procedure. If you enter a day, also enter the month and year.';

export function getProcedureDateInput({ procedureMonth, procedureDate }) {
  const date = procedureDate ? String(procedureDate).slice(0, 10) : '';
  return { month: procedureMonth || date.slice(0, 7), day: date.slice(8, 10) };
}

export function getProcedureDatePayload({ month = '', day = '' } = {}) {
  if (month === '' && day === '') return { procedureMonth: null, procedureDate: null };
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  if (day === '') return { procedureMonth: month, procedureDate: null };
  if (!/^\d{1,2}$/.test(day)) return null;
  const procedureDate = `${month}-${day.padStart(2, '0')}`;
  const parsed = new Date(procedureDate);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== procedureDate) return null;
  return { procedureMonth: null, procedureDate };
}

export function requireProcedureDatePayload(value) {
  const payload = getProcedureDatePayload(value);
  if (!payload) throw new Error(PROCEDURE_DATE_ERROR);
  return payload;
}

export function formatProcedureDateInput(value) {
  const payload = getProcedureDatePayload(value);
  if (!payload?.procedureDate && !payload?.procedureMonth) return '';
  const date = new Date(payload.procedureDate || `${payload.procedureMonth}-01`);
  const options = { year: 'numeric', month: 'long', timeZone: 'UTC' };
  if (payload.procedureDate) options.day = 'numeric';
  return date.toLocaleDateString('en-US', options);
}
