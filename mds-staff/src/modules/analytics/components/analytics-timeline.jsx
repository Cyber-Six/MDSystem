import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import AnalyticsPopover, { primary, quiet } from './analytics-popover';
import { fetchAnalyticsDateBounds, PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, AUTO_SCALE_LABELS, automaticGrouping, isIntraday, reportGrouping, monthRange, timelinePage, timelineWindow, quickRange, rangeError } from '../timeline';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const display = day => dateFormat.format(new Date(day.slice(0, 10))) + (day.length > 10 ? ' ' + day.slice(11, 16) : '');
const numericDate = day => day.slice(5, 10) + '-' + day.slice(0, 4);
const control = 'inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-40';
const active = 'bg-secondary-800 text-white dark:bg-primary-400 dark:text-neutral-900';
const idle = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

const months = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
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
    ...WINDOWS.filter(([key]) => key !== '1d').map(([key, label]) => ['Last ' + label, quickRange(key, today)]),
    ['Year to date', { startDate: today.slice(0, 4) + '-01-01', endDate: today }],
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

export default function AnalyticsTimeline({ branch, range, onChange, grouping, onGroupingChange, children }) {
  const today = toLocalDateString(new Date());
  const [cursor, setCursor] = useState(range.endDate);
  const [windowRange, setWindowRange] = useState(() => grouping === 'auto' ? range : null);
  const [preset, setPreset] = useState(null);
  const [windowUnit, setWindowUnit] = useState(null);
  const [maxActive, setMaxActive] = useState(false);
  const [maxState, setMaxState] = useState(null);
  const clickTimer = useRef(null);
  useEffect(() => () => clearTimeout(clickTimer.current), []);
  const autoUnit = windowUnit || automaticGrouping(windowRange || range);
  const unit = grouping === 'auto' ? autoUnit : grouping;
  const intraday = isIntraday(unit);
  const page = grouping === 'auto' && windowRange && !intraday
    ? timelineWindow(unit, windowRange || range) : timelinePage(unit, cursor);
  const [anchor, setAnchor] = useState(null);

  useEffect(() => {
    if (!maxActive) return;
    const controller = new AbortController();
    setMaxState({ branch, loading: true });
    fetchAnalyticsDateBounds(branch, controller.signal).then(bounds => {
      if (controller.signal.aborted) return;
      if (!bounds) {
        setMaxState({ branch, error: 'No dated analytics records for this branch.' });
        setMaxActive(false);
        return;
      }
      setPreset('max');
      setWindowUnit('whole');
      setWindowRange(bounds);
      setCursor(bounds.endDate);
      onGroupingChange('auto');
      onChange(bounds);
      setMaxState(null);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setMaxState({ branch, error: 'Could not load the full date range. Try Max again.' });
      setMaxActive(false);
    });
    return () => controller.abort();
  }, [branch, maxActive, onChange, onGroupingChange]);

  function apply(next, pageCursor = next.endDate) {
    clearTimeout(clickTimer.current);
    onChange(next);
    setCursor(pageCursor);
    setAnchor(null);
  }

  function changeUnit(next) {
    clearTimeout(clickTimer.current);
    const days = dayOnly(range);
    if (next === 'auto') setWindowRange(days);
    if (next === 'hourly') {
      const day = { startDate: days.endDate, endDate: days.endDate };
      apply(day);
    } else if (range.startDate.length > 10) {
      apply(days);
    }
    setMaxActive(false);
    setMaxState(null);
    setPreset(null);
    setWindowUnit(null);
    setAnchor(null);
    onGroupingChange(next);
  }

  function applyWindow(next, key = null, scale = automaticGrouping(next)) {
    setMaxActive(false);
    setMaxState(null);
    onGroupingChange('auto');
    setPreset(key);
    setWindowUnit(scale);
    setWindowRange(next);
    apply(next);
  }

  function pickPeriod(period) {
    if (anchor === 'pick') return setAnchor(period);
    setMaxActive(false);
    setMaxState(null);
    setPreset(null);
    // The weekly cursor anchors the last visible week, independently of the selection.
    const keepPage = unit === 'weekly' && grouping === 'weekly';
    if (!anchor) return apply(period, keepPage ? cursor : period.endDate);
    const [first, last] = period.startDate < anchor.startDate ? [period, anchor] : [anchor, period];
    const next = { startDate: first.startDate, endDate: last.endDate };
    if (!intraday && rangeError(next)) setAnchor(null);
    else apply(next, keepPage ? cursor : next.endDate);
  }

  function navigate(target) {
    clearTimeout(clickTimer.current);
    if (typeof target === 'string') setCursor(target);
    else { setWindowRange(target); setCursor(target.endDate); }
  }

  function invalidTarget(target) {
    return !!rangeError(typeof target === 'string' ? { startDate: target, endDate: target } : target);
  }

  return (
    <section aria-label="Report timeline" className="mb-2.5 space-y-2 border-b border-neutral-200 pb-2.5 text-xs text-secondary-800 dark:border-neutral-700 dark:text-neutral-200">
      <div className="flex flex-wrap items-center gap-2">
        <AnalyticsPopover wide={grouping !== 'hourly'} title={grouping === 'hourly' ? 'Select day and hours' : 'Select date range'}
          trigger={<><CalendarDays size={17} className="shrink-0 text-navigation dark:text-sky-400" />
            <span aria-live="polite">{display(range.startDate)} – {display(range.endDate)}</span><ChevronDown size={15} /></>}>
          {close => <RangeEditor range={range} hourly={grouping === 'hourly'} close={close}
            onApply={next => {
              if (grouping === 'auto') applyWindow(next);
              else apply(next);
            }} />}
        </AnalyticsPopover>
        <div className="max-w-full">
          <FilterDropdown compactBlue label="Group by" value={grouping}
            options={[{ value: 'auto', label: 'Auto (' + (AUTO_SCALE_LABELS[autoUnit] || PERIOD_PRESETS.find(item => item.value === autoUnit)?.label || autoUnit) + ')' }, ...PERIOD_PRESETS]}
            onChange={changeUnit} />
        </div>
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Quick ranges">
        {WINDOWS.map(([key, label, scale]) => {
          const next = quickRange(key, today);
          const selected = preset === key;
          return <button type="button" key={key} aria-pressed={selected} title={display(next.startDate) + ' – ' + display(today)}
            onClick={() => applyWindow(next, key, scale)} className={control + ' ' + (selected ? active : idle)}>{label}</button>;
        })}
        <button type="button" aria-pressed={preset === 'max' && maxActive} disabled={maxState?.loading}
          className={control + ' ' + (preset === 'max' && maxActive ? active : idle)}
          onClick={() => {
            clearTimeout(clickTimer.current);
            setAnchor(null);
            setMaxActive(true);
          }}>Max</button>
      </div>
      {maxState?.branch === branch && maxState?.error && <p role="alert">{maxState.error}</p>}
      {maxState?.loading && <p role="status">Loading the full date range…</p>}
      <div className="flex flex-wrap items-center gap-2">
        {unit === 'whole' ? (
          <div className={control + ' w-full tabular-nums ' + active}>
            {numericDate(range.startDate)} - {numericDate(range.endDate)}
          </div>
        ) : <>
        <div className="flex items-center gap-1 font-semibold tabular-nums">
          <button type="button" aria-label={'Previous ' + page.step} className={control + ' ' + idle}
            disabled={invalidTarget(page.previous) || (intraday && !!anchor)}
            onClick={() => navigate(page.previous)}><ChevronLeft size={15} /></button>
          {page.title}
          <button type="button" aria-label={'Next ' + page.step} className={control + ' ' + idle}
            disabled={invalidTarget(page.next) || (intraday && !!anchor)}
            onClick={() => navigate(page.next)}><ChevronRight size={15} /></button>
        </div>
        <div role="group" aria-label={unit + ' periods'} className={'w-full gap-1 lg:w-auto lg:flex-1 ' + (unit === 'hourly' ? 'grid grid-cols-4 sm:grid-cols-8' : 'flex flex-wrap')}>
          {page.items.map(period => {
            const start = intraday ? range.startDate : range.startDate.slice(0, 10);
            const end = intraday && range.endDate.length === 10 ? range.endDate + 'T23:59:59.999' : intraday ? range.endDate : range.endDate.slice(0, 10);
            const selected = period.endDate >= start && period.startDate <= end;
            const edge = selected && !(intraday && range.startDate.length === 10) && (start >= period.startDate || end <= period.endDate);
            const highlight = edge ? active : selected ? 'bg-primary-100 text-secondary-900 dark:bg-primary-500/20 dark:text-primary-300' : 'bg-neutral-50 dark:bg-neutral-700/50 ' + idle;
            return <button type="button" key={period.startDate} title={display(period.startDate) + ' – ' + display(period.endDate)} aria-pressed={selected}
              className={control + (unit === 'hourly' ? ' ' : ' flex-auto ') + highlight + (anchor?.startDate === period.startDate ? ' ring-2 ring-primary-500' : '')}
              disabled={!intraday && !!rangeError(period)} onClick={event => {
                if (!event.detail) return pickPeriod(period);
                clearTimeout(clickTimer.current);
                clickTimer.current = setTimeout(() => pickPeriod(period), 250);
              }} onDoubleClick={() => {
                clearTimeout(clickTimer.current);
                setAnchor(period);
              }}>{period.label}</button>;
          })}
        </div>
        <button type="button" aria-pressed={!!anchor} className={control + ' ml-auto border border-neutral-200 dark:border-neutral-600 ' + idle}
          onClick={() => { clearTimeout(clickTimer.current); setAnchor(anchor ? null : 'pick'); }}>{anchor ? 'Cancel selection' : 'Select span'}</button>
        </>}
      </div>
      {unit !== 'whole' && <p className="text-neutral-500 dark:text-neutral-400">Select a period to filter the report, or double-click a period and select another to choose a span.
        {reportGrouping(range, grouping) === 'hourly' && ' Appointments, vaccinations and dental procedures use the full day because only dates are recorded.'}</p>}
      {anchor && <p role="status">{anchor === 'pick' ? 'Choose the first period.' : 'From ' + display(anchor.startDate) + ' — choose the last period.'}</p>}
    </section>
  );
}
