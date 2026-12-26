import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import AnalyticsPopover, { primary, quiet } from './analytics-popover';
import { fetchAnalyticsDateBounds, PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, reportGrouping, monthRange, timelinePage, quickRange, rangeError } from '../timeline';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const display = day => dateFormat.format(new Date(day.slice(0, 10))) + (day.length > 10 ? ' ' + day.slice(11, 16) : '');
const months = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayOnly = range => ({ startDate: range.startDate.slice(0, 10), endDate: range.endDate.slice(0, 10) });
const hours = Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: String(hour).padStart(2, '0') + ':00' }));
const selected = 'bg-navigation font-semibold text-[#fff]';
const hover = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

function useMaxRange(branch, request, onLoaded) {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    if (!request) {
      setStatus(null);
      return;
    }
    const controller = new AbortController();
    setStatus({ loading: true });
    fetchAnalyticsDateBounds(branch, controller.signal).then(bounds => {
      if (controller.signal.aborted) return;
      if (!bounds) {
        setStatus({ error: 'No dated analytics records for this branch.' });
        return;
      }
      setStatus(null);
      onLoaded({ branch, bounds });
    }).catch(() => {
      if (!controller.signal.aborted) setStatus({ error: 'Could not load the full date range. Try Max again.' });
    });
    return () => controller.abort();
  }, [branch, request, onLoaded]);
  return status;
}

function RangeEditor({ branch, range, hourly, onApply, close, maxActive }) {
  const [maxRequest, setMaxRequest] = useState(0);
  const [isMax, setIsMax] = useState(maxActive);
  const [draft, setDraft] = useState(() => dayOnly(range));
  const [cursor, setCursor] = useState(range.endDate.slice(0, 10));
  const previewMax = useCallback(({ bounds }) => {
    setDraft(bounds);
    setCursor(bounds.endDate);
    setIsMax(true);
    setMaxRequest(0);
  }, []);
  const maxStatus = useMaxRange(branch, maxRequest, previewMax);
  const [anchor, setAnchor] = useState('');
  const [first, setFirst] = useState(Number(range.startDate.slice(11, 13) || 0));
  const [last, setLast] = useState(Number(range.endDate.slice(11, 13) || 23));
  const today = toLocalDateString(new Date());
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const shortcuts = [
    ['Today', { startDate: today, endDate: today }],
    ['Yesterday', { startDate: yesterday, endDate: yesterday }],
    ...WINDOWS.filter(([key]) => key !== '1d').map(([key, label]) => ['Last ' + label, quickRange(key, today)]),
    ['Year to date', { startDate: today.slice(0, 4) + '-01-01', endDate: today }],
  ];
  const date = new Date(cursor);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const bounds = monthRange(year, month);
  const offset = (new Date(bounds.startDate).getUTCDay() + 6) % 7;
  const error = maxStatus?.error || (!isMax && rangeError(draft))
    || (hourly && first > last && 'The last hour must be at or after the first hour.');
  const canApply = !error && !maxRequest;

  function edit(next) {
    setMaxRequest(0);
    setIsMax(false);
    setDraft(next);
    setAnchor('');
    if (!rangeError({ startDate: next.endDate, endDate: next.endDate })) setCursor(next.endDate);
  }

  function pick(day) {
    setMaxRequest(0);
    setIsMax(false);
    if (hourly || !anchor) {
      setDraft({ startDate: day, endDate: day });
      if (!hourly) setAnchor(day);
    } else {
      setDraft({ startDate: day < anchor ? day : anchor, endDate: day < anchor ? anchor : day });
      setAnchor('');
    }
  }

  function apply() {
    if (!canApply) return;
    if (hourly) {
      const periods = timelinePage('hourly', draft.startDate).items;
      onApply({ startDate: periods[first].startDate, endDate: periods[last].endDate });
    } else if (isMax) onApply(draft, true);
    else onApply(draft);
    close();
  }

  return <>
    <div className="flex flex-col gap-2 sm:flex-row">
      {!hourly && <div role="group" aria-label="Quick ranges" className="flex gap-1 overflow-x-auto sm:w-28 sm:shrink-0 sm:flex-col sm:border-r sm:pr-2 dark:border-neutral-700">
        {shortcuts.map(([label, next]) => {
          const active = !isMax && next.startDate === draft.startDate && next.endDate === draft.endDate;
          return <button key={label} type="button" aria-pressed={active} onClick={() => edit(next)}
            className={'min-h-8 shrink-0 whitespace-nowrap rounded-md px-2 text-left text-xs ' + (active ? 'bg-navigation-soft font-semibold text-navigation-ink dark:bg-sky-500/20 dark:text-sky-300' : hover)}>{label}</button>;
        })}
        <button type="button" aria-pressed={isMax} disabled={maxStatus?.loading}
          className="min-h-8 shrink-0 rounded-md px-2 text-left text-xs hover:bg-neutral-100 aria-pressed:bg-navigation-soft aria-pressed:font-semibold aria-pressed:text-navigation-ink dark:hover:bg-neutral-700 dark:aria-pressed:bg-sky-500/20 dark:aria-pressed:text-sky-300"
          onClick={() => {
            setAnchor('');
            setMaxRequest(previous => previous + 1);
          }}>Max</button>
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
            maxStatus?.loading ? 'Loading the full date range...' :
            anchor ? 'Choose an end date or apply for this day only.' : 'Select a start and end date.'}
        </p>
      </div>
    </div>
    {error && <p role="alert" className="mt-2 text-error-600 dark:text-error-400">{error}</p>}
    <div className="mt-2 flex justify-end gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-700">
      <button type="button" className={quiet} onClick={close}>Cancel</button>
      <button type="button" className={primary} disabled={!canApply} onClick={apply}>Apply range</button>
    </div>
  </>;
}

export default function AnalyticsTimeline({ branch, range, onChange, grouping, onGroupingChange, children }) {
  const [maxBranch, setMaxBranch] = useState(null);
  const hourly = grouping === 'hourly';
  const days = dayOnly(range);
  const autoUnit = reportGrouping(days, 'auto');
  const autoLabel = PERIOD_PRESETS.find(item => item.value === autoUnit)?.label || autoUnit;
  const refreshMax = useCallback(({ branch, bounds }) => {
    setMaxBranch(branch);
    onChange(bounds);
  }, [onChange]);
  const status = useMaxRange(branch, !!maxBranch && maxBranch !== branch, refreshMax);

  function changeUnit(next) {
    if (next === 'hourly') {
      setMaxBranch(null);
      onChange({ startDate: days.endDate, endDate: days.endDate });
    } else if (hourly) onChange(days);
    onGroupingChange(next);
  }

  function apply(next, fullRange = false) {
    setMaxBranch(fullRange ? branch : null);
    if (fullRange) onGroupingChange('auto');
    onChange(next);
  }

  return <>
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <AnalyticsPopover wide={!hourly} title={hourly ? 'Select day and hours' : 'Select date range'}
        trigger={<>
          <CalendarDays size={17} className="shrink-0 text-navigation dark:text-sky-400" />
          <span aria-live="polite">{display(range.startDate)}
            {range.startDate !== range.endDate && ' \u2013 ' + display(range.endDate)}
          </span>
          <ChevronDown size={15} />
        </>}>
        {close => <RangeEditor key={branch} branch={branch} range={range} hourly={hourly}
          maxActive={maxBranch === branch} close={close} onApply={apply} />}
      </AnalyticsPopover>
      <div className="max-w-full">
        <FilterDropdown compactBlue label="Group by" value={grouping}
          options={[{ value: 'auto', label: 'Auto (' + autoLabel + ')' }, ...PERIOD_PRESETS]}
          onChange={changeUnit} />
      </div>
      {children}
    </div>
    {status?.loading && <p role="status" className="mt-1 text-xs">Loading the full date range...</p>}
    {status?.error && <p role="alert" className="mt-1 text-xs">{status.error}</p>}
  </>;
}
