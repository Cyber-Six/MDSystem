// ISO calendar arithmetic deliberately ignores local daylight-saving transitions.
const DAY = 86400000;
const iso = date => date.toISOString().slice(0, 10);

export const WINDOWS = [
  ['7d', '7 days'], ['30d', '30 days'], ['3m', '3 months'],
  ['6m', '6 months'], ['12m', '12 months'], ['ytd', 'Year to date'],
];

export function monthRange(year, month) {
  return {
    startDate: iso(new Date(Date.UTC(year, month, 1))),
    endDate: iso(new Date(Date.UTC(year, month + 1, 0))),
  };
}

export function quickRange(preset, today) {
  const date = new Date(today);
  const year = date.getUTCFullYear();
  let startDate;
  if (preset === 'ytd') startDate = year + '-01-01';
  else if (preset.endsWith('d')) startDate = iso(new Date(date.getTime() - (parseInt(preset, 10) - 1) * DAY));
  else startDate = monthRange(year, date.getUTCMonth() + 1 - parseInt(preset, 10)).startDate;
  return { startDate, endDate: today };
}

export function rangeError({ startDate, endDate }) {
  if (![startDate, endDate].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day)
    && day >= '1000-01-01' && Number.isFinite(Date.parse(day)) && iso(new Date(day)) === day)) {
    return 'Enter two valid dates.';
  }
  if (startDate > endDate) return 'The end date must be on or after the start date.';
  if (Date.parse(endDate) - Date.parse(startDate) > 3660 * DAY) return 'Choose dates no more than 3,660 days apart.';
  return '';
}

export function automaticGrouping({ startDate, endDate }) {
  const days = (Date.parse(endDate) - Date.parse(startDate)) / DAY + 1;
  if (days <= 31) return 'daily';
  if (days <= 100) return 'weekly';
  if (days <= 730) return 'monthly';
  return days <= 1827 ? 'quarterly' : 'yearly';
}
