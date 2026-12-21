import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import { PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, automaticGrouping, monthRange, timelinePage, quickRange, rangeError } from '../timeline';
import AnalyticsPopover, { primary, quiet } from './analytics-popover';

const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const months = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const display = day => dates.format(new Date(day.slice(0, 10)));
const dayOnly = range => ({ startDate: range.startDate.slice(0, 10), endDate: range.endDate.slice(0, 10) });
const hours = Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: String(hour).padStart(2, '0') + ':00' }));
const selected = 'bg-navigation font-semibold text-[#fff]';
const hover = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

function RangeEditor({ range, hourly, onApply, close }) {
  const [draft, setDraft] = useState(() => dayOnly(range));
  const [cursor, setCursor] = useState(draft.endDate);
  const [anchor, setAnchor] = useState('');
  const [first, setFirst] = useState(Number(range.startDate.slice(11, 13) || 0));
  const [last, setLast] = useState(Number(range.endDate.slice(11, 13) || 23));
  const today = toLocalDateString(new Date());
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const shortcuts = [
    ['Today', { startDate: today, endDate: today }],
    ['Yesterday', { startDate: yesterday, endDate: yesterday }],
    ...WINDOWS.map(([key, label]) => [key === 'ytd' ? label : 'Last ' + label, quickRange(key, today)]),
  ];
  const date = new Date(cursor);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const bounds = monthRange(year, month);
  const offset = (new Date(bounds.startDate).getUTCDay() + 6) % 7;
  const error = rangeError(draft) || (hourly && first > last && 'The last hour must be at or after the first hour.');

  function edit(next) {
    setDraft(next);
    setAnchor('');
    if (!rangeError({ startDate: next.endDate, endDate: next.endDate })) setCursor(next.endDate);
  }

  function pick(day) {
    if (hourly || !anchor) {
      setDraft({ startDate: day, endDate: day });
      if (!hourly) setAnchor(day);
    } else {
      setDraft({ startDate: day < anchor ? day : anchor, endDate: day < anchor ? anchor : day });
      setAnchor('');
    }
  }

  function apply() {
    if (error) return;
    if (hourly) {
      const periods = timelinePage('hourly', draft.startDate).items;
      onApply({ startDate: periods[first].startDate, endDate: periods[last].endDate });
    } else onApply(draft);
    close();
  }

  return <>
    <div className="flex flex-col gap-2 sm:flex-row">
      {!hourly && <div role="group" aria-label="Quick ranges" className="flex gap-1 overflow-x-auto sm:w-28 sm:shrink-0 sm:flex-col sm:border-r sm:pr-2 dark:border-neutral-700">
        {shortcuts.map(([label, next]) => {
          const active = next.startDate === draft.startDate && next.endDate === draft.endDate;
          return <button key={label} type="button" aria-pressed={active} onClick={() => edit(next)}
            className={'min-h-8 shrink-0 whitespace-nowrap rounded-md px-2 text-left text-xs ' + (active ? 'bg-navigation-soft font-semibold text-navigation-ink dark:bg-sky-500/20 dark:text-sky-300' : hover)}>{label}</button>;
        })}
      </div>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between font-semibold">
          <button type="button" aria-label="Previous month" className={quiet} disabled={bounds.startDate === '1000-01-01'}
            onClick={() => setCursor(monthRange(year, month - 1).startDate)}><ChevronLeft size={18} /></button>
          <span aria-live="polite">{months.format(date)}</span>
          <button type="button" aria-label="Next month" className={quiet} disabled={bounds.endDate === '9999-12-31'}
            onClick={() => setCursor(monthRange(year, month + 1).startDate)}><ChevronRight size={18} /></button>
        </div>
        <div className="grid grid-cols-7 gap-y-0.5 text-center tabular-nums">
          {['Mo','Tu','We','Th','Fr','Sa','Su'].map(name => <span key={name} className="py-1 text-xs text-secondary-500 dark:text-neutral-400">{name}</span>)}
          {Array.from({ length: Number(bounds.endDate.slice(-2)) }, (_, i) => {
            const day = bounds.startDate.slice(0, 8) + String(i + 1).padStart(2, '0');
            const edge = day === draft.startDate || day === draft.endDate;
            const inside = day > draft.startDate && day < draft.endDate;
            return <button type="button" key={day} aria-label={display(day)} aria-pressed={edge || inside}
              aria-current={day === today ? 'date' : undefined} onClick={() => pick(day)}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              className={'h-8 focus-visible:z-10 aria-[current=date]:underline ' + (edge ? 'rounded-md ' + selected : inside ? 'bg-navigation-soft text-navigation-ink dark:bg-sky-500/20 dark:text-sky-200' : 'rounded-md ' + hover)}>
              {i + 1}
            </button>;
          })}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(hourly ? ['startDate'] : ['startDate', 'endDate']).map(key =>
            <label key={key} className={'min-w-0 text-xs font-medium ' + (hourly ? 'col-span-2' : '')}>
              {hourly ? 'Report day' : key === 'startDate' ? 'Start date' : 'End date'}
              <input type="date" min="1000-01-01" max="9999-12-31" value={draft[key]}
                className="mt-1 block h-8 text-xs w-full min-w-0 rounded-md border border-neutral-300 bg-transparent px-1 dark:border-neutral-600 dark:[color-scheme:dark]"
                onChange={event => {
                  const day = event.target.value;
                  edit(hourly ? { startDate: day, endDate: day } : { ...draft, [key]: day });
                  if (!rangeError({ startDate: day, endDate: day })) setCursor(day);
                }} />
            </label>)}
          {hourly && <>
            <FilterDropdown compactBlue label="First" value={first} onChange={setFirst} options={hours} />
            <FilterDropdown compactBlue label="Last" value={last} onChange={setLast} options={hours} />
          </>}
        </div>
        <p role="status" className="mt-1 text-xs text-secondary-500 dark:text-neutral-400">
          {hourly ? 'Includes the full last hour. Appointments, vaccinations and dental procedures use the full day.' :
            anchor ? 'Choose an end date or apply for this day only.' : 'Select a start and end date.'}
        </p>
      </div>
    </div>
    {error && <p role="alert" className="mt-2 text-error-600 dark:text-error-400">{error}</p>}
    <div className="mt-2 flex justify-end gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-700">
      <button type="button" className={quiet} onClick={close}>Cancel</button>
      <button type="button" className={primary} disabled={!!error} onClick={apply}>Apply range</button>
    </div>
  </>;
}

export default function AnalyticsTimeline({ range, onChange, grouping, onGroupingChange }) {
  const days = dayOnly(range);
  const hourly = grouping === 'hourly';
  const label = display(days.startDate) + (hourly ? ' \u00b7 ' + (range.startDate.slice(11, 16) || '00:00') + ' \u2013 ' + (range.endDate.slice(11, 16) || '23:59')
    : days.startDate === days.endDate ? '' : ' \u2013 ' + display(days.endDate));

  return <>
    <AnalyticsPopover wide={!hourly} title={hourly ? 'Select day and hours' : 'Select date range'}
      trigger={<><CalendarDays size={17} className="shrink-0 text-navigation dark:text-sky-400" />{label}<ChevronDown size={15} /></>}>
      {close => <RangeEditor range={range} hourly={hourly} onApply={onChange} close={close} />}
    </AnalyticsPopover>
    <div className="max-w-full">
      <FilterDropdown compactBlue label="Group by" value={grouping}
        options={[{ value: 'auto', label: 'Auto (' + automaticGrouping(days) + ')' }, ...PERIOD_PRESETS]}
        onChange={next => {
          onGroupingChange(next);
          if (next === 'hourly') onChange({ startDate: days.endDate, endDate: days.endDate });
          else if (hourly) onChange(days);
        }} />
    </div>
  </>;
}
