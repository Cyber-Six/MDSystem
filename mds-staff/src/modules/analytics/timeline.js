// ISO calendar arithmetic deliberately ignores local daylight-saving transitions.
const DAY = 86400000;
const iso = date => date.toISOString().slice(0, 10);

export const WINDOWS = [
  ['1d', '1 day', 'six-hour'], ['7d', '7 days', 'daily'], ['30d', '30 days', 'four-periods'],
  ['3m', '3 months', 'biweekly'], ['6m', '6 months', 'monthly'], ['12m', '12 months', 'quarterly'],
];

export const AUTO_SCALE_LABELS = {
  'six-hour': '6 hours',
  'four-periods': 'Four periods',
  biweekly: 'Every 2 weeks',
  whole: 'Whole range',
};

export const isIntraday = unit => unit === 'hourly' || unit === 'six-hour';

export function monthRange(year, month) {
  return {
    startDate: iso(new Date(Date.UTC(year, month, 1))),
    endDate: iso(new Date(Date.UTC(year, month + 1, 0))),
  };
}

// Show every period touched by a quick range, including partial calendar periods.
export function timelineWindow(unit, range) {
  const start = Date.parse(range.startDate.slice(0, 10));
  const endDay = range.endDate.slice(0, 10);
  const end = Date.parse(endDay);
  const days = Math.round((end - start) / DAY) + 1;
  const items = [];
  const divisions = unit === 'whole' ? 1 : unit === 'four-periods' ? Math.min(days, 4) : 0;
  for (let time = start; time <= end;) {
    const day = iso(new Date(time));
    let period;
    if (divisions || unit === 'biweekly') {
      const next = divisions ? start + Math.floor((items.length + 1) * days / divisions) * DAY : time + 14 * DAY;
      period = datePeriod(day, iso(new Date(Math.min(next - DAY, end))));
    } else {
      const calendarPeriod = timelinePage(unit, day).items.find(item => item.startDate <= day && item.endDate >= day);
      const endDate = calendarPeriod.endDate > endDay ? endDay : calendarPeriod.endDate;
      period = { ...calendarPeriod, startDate: day, endDate };
      if (unit === 'weekly') period = datePeriod(day, endDate);
    }
    items.push(period);
    time = Date.parse(period.endDate) + DAY;
  }
  const shift = offset => ({ startDate: iso(new Date(start + offset * days * DAY)), endDate: iso(new Date(end + offset * days * DAY)) });
  return { title: range.startDate.slice(0, 4) === range.endDate.slice(0, 4) ? range.startDate.slice(0, 4) : range.startDate.slice(0, 4) + ' – ' + range.endDate.slice(0, 4),
    step: 'range', previous: shift(-1), next: shift(1), items };
}

export function quickRange(preset, today) {
  const date = new Date(today);
  const year = date.getUTCFullYear();
  let startDate;
  if (preset.endsWith('d')) startDate = iso(new Date(date.getTime() - (parseInt(preset, 10) - 1) * DAY));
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
  const days = (Date.parse(endDate.slice(0, 10)) - Date.parse(startDate.slice(0, 10))) / DAY + 1;
  if (days === 1) return 'six-hour';
  if (days <= 14) return 'daily';
  if (days <= 45) return 'weekly';
  if (days <= 190) return 'monthly';
  return days <= 1827 ? 'quarterly' : 'yearly';
}

export function reportGrouping(range, unit) {
  if (range.startDate.length > 10) return 'hourly';
  if (unit === 'four-periods' || unit === 'biweekly') return 'weekly';
  if (unit === 'auto' || unit === 'whole' || (isIntraday(unit) && range.startDate !== range.endDate)) {
    const automatic = automaticGrouping(range);
    return automatic === 'six-hour' ? 'hourly' : automatic;
  }
  if (unit === 'six-hour') return 'hourly';
  return unit;
}

const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

function datePeriod(startDate, endDate) {
  const first = shortDay.format(new Date(startDate));
  const last = shortDay.format(new Date(endDate));
  return { label: startDate === endDate ? first : first + ' – ' + last, startDate, endDate };
}

export function timelinePage(unit, cursor) {
  const day = cursor.slice(0, 10);
  const date = new Date(day);
  const year = date.getUTCFullYear();
  const shift = n => iso(new Date(date.getTime() + n * DAY));
  const list = (count, build) => Array.from({ length: count }, (_, i) => build(i));
  if (isIntraday(unit)) {
    const width = unit === 'six-hour' ? 6 : 1;
    const clock = hour => String(hour).padStart(2, '0') + ':00';
    return {
      title: shortDay.format(date) + ' ' + year, step: 'day', previous: shift(-1), next: shift(1),
      items: list(24 / width, i => {
        const start = clock(i * width);
        const end = String((i + 1) * width - 1).padStart(2, '0') + ':59';
        return {
          label: width === 1 ? start : start + ' – ' + end,
          startDate: day + 'T' + start + ':00', endDate: day + 'T' + end + ':59.999',
        };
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
