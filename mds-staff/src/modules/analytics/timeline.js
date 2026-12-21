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

const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

export function timelinePage(unit, cursor) {
  const day = cursor.slice(0, 10);
  const date = new Date(day);
  const year = date.getUTCFullYear();
  const shift = n => iso(new Date(date.getTime() + n * DAY));
  const list = (count, build) => Array.from({ length: count }, (_, i) => build(i));
  if (unit === 'hourly') {
    return {
      title: shortDay.format(date) + ' ' + year, step: 'day', previous: shift(-1), next: shift(1),
      items: list(24, i => {
        const hour = String(i).padStart(2, '0');
        const prefix = day + 'T' + hour;
        return { label: hour + ':00', startDate: prefix + ':00:00', endDate: prefix + ':59:59.999' };
      }),
    };
  }
  if (unit === 'daily' || unit === 'weekly') {
    const weekly = unit === 'weekly';
    const monday = -((date.getUTCDay() + 6) % 7);
    const length = weekly ? 7 : 1;
    const count = weekly ? 6 : 7;
    const first = weekly ? monday - 35 : monday;
    return {
      title: shift(first).slice(0, 4) === String(year) ? String(year) : shift(first).slice(0, 4) + ' – ' + year,
      step: weekly ? 'six weeks' : 'week', previous: shift(-length * count), next: shift(length * count),
      items: list(count, i => {
        const startDate = shift(first + i * length);
        const endDate = shift(first + i * length + length - 1);
        const label = shortDay.format(new Date(startDate)) + (weekly ? ' – ' + shortDay.format(new Date(endDate)) : '');
        return { label, startDate, endDate };
      }),
    };
  }
  const yearly = unit === 'yearly';
  const firstYear = yearly ? year - year % 10 : year;
  const width = yearly ? 12 : unit === 'quarterly' ? 3 : 1;
  const step = yearly ? 10 : 1;
  return {
    title: yearly ? firstYear + ' – ' + (firstYear + 9) : String(year), step: yearly ? 'decade' : 'year',
    previous: (firstYear - step) + '-01-01', next: (firstYear + step) + '-01-01',
    items: list(step * 12 / width, i => {
      const startDate = monthRange(firstYear, i * width).startDate;
      const endDate = monthRange(firstYear, (i + 1) * width - 1).endDate;
      const label = yearly ? String(firstYear + i) : width === 3 ? 'Q' + (i + 1) : monthName.format(new Date(startDate));
      return { label, startDate, endDate };
    }),
  };
}
