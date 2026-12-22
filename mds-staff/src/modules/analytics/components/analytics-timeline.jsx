import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { fetchAnalyticsDateBounds, PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, AUTO_SCALE_LABELS, automaticGrouping, isIntraday, reportGrouping, timelinePage, timelineWindow, quickRange, rangeError } from '../timeline';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const display = day => dateFormat.format(new Date(day.slice(0, 10))) + (day.length > 10 ? ' ' + day.slice(11, 16) : '');
const numericDate = day => day.slice(5, 10) + '-' + day.slice(0, 4);
const control = 'inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-40';
const active = 'bg-secondary-800 text-white dark:bg-primary-400 dark:text-neutral-900';
const idle = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

export default function AnalyticsTimeline({ branch, range, onChange, grouping, onGroupingChange }) {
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
  const [draft, setDraft] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const error = draft && rangeError(draft);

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
      onChange(bounds);
      setMaxState(null);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setMaxState({ branch, error: 'Could not load the full date range. Try Max again.' });
      setMaxActive(false);
    });
    return () => controller.abort();
  }, [branch, maxActive, onChange]);

  function apply(next, pageCursor = next.endDate) {
    clearTimeout(clickTimer.current);
    onChange(next);
    setCursor(pageCursor);
    setDraft(null);
    setAnchor(null);
  }

  function changeUnit(next) {
    clearTimeout(clickTimer.current);
    if (next === 'auto' && !windowRange) setWindowRange(range);
    setDraft(null);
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
    if (!intraday && rangeError(next)) {
      setAnchor(null);
      setDraft(next);
    } else apply(next, keepPage ? cursor : next.endDate);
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
        <div className="mr-auto flex items-center gap-2 font-semibold tabular-nums" aria-live="polite">
          <CalendarDays className="h-4 w-4 text-secondary-500 dark:text-primary-400" aria-hidden="true" />
          {display(range.startDate)} – {display(range.endDate)}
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
              setDraft(null);
              setAnchor(null);
              onGroupingChange('auto');
              setMaxActive(true);
            }}>Max</button>
          <button type="button" aria-expanded={!!draft} className={control + ' ' + (draft ? active : idle)}
            onClick={() => {
              clearTimeout(clickTimer.current);
              setMaxActive(false);
              setMaxState(null);
              setDraft(draft ? null : { startDate: range.startDate.slice(0, 10), endDate: range.endDate.slice(0, 10) });
              setAnchor(null);
            }}>Custom</button>
        </div>
        <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 dark:border-neutral-600">
          Timeline
          <select className="h-8 border-0 bg-transparent p-0 text-xs font-semibold dark:bg-neutral-800" value={grouping}
            onChange={event => changeUnit(event.target.value)}>
            <option value="auto">Auto ({AUTO_SCALE_LABELS[autoUnit] || PERIOD_PRESETS.find(item => item.value === autoUnit)?.label || autoUnit})</option>
            {PERIOD_PRESETS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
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
                setDraft(null);
                setAnchor(period);
              }}>{period.label}</button>;
          })}
        </div>
        <button type="button" aria-pressed={!!anchor} className={control + ' ml-auto border border-neutral-200 dark:border-neutral-600 ' + idle}
          onClick={() => { clearTimeout(clickTimer.current); setDraft(null); setAnchor(anchor ? null : 'pick'); }}>{anchor ? 'Cancel selection' : 'Select span'}</button>
        </>}
      </div>
      {unit !== 'whole' && <p className="text-neutral-500 dark:text-neutral-400">Select a period to filter the report, or double-click a period and select another to choose a span.
        {reportGrouping(range, grouping) === 'hourly' && ' Appointments, vaccinations and dental procedures use the full day because only dates are recorded.'}</p>}
      {anchor && <p role="status">{anchor === 'pick' ? 'Choose the first period.' : 'From ' + display(anchor.startDate) + ' — choose the last period.'}</p>}
      {draft && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (!error) applyWindow(draft); }}>
          {['startDate', 'endDate'].map(key => (
            <label key={key} className="flex items-center gap-2">{key === 'startDate' ? 'Start date' : 'End date'}
              <input type="date" required value={draft[key]} className="rounded-md border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-600 dark:[color-scheme:dark]"
                onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
            </label>
          ))}
          <button type="submit" disabled={!!error} className={control + ' ' + active}>Apply dates</button>
          <button type="button" className={control + ' ' + idle} onClick={() => setDraft(null)}>Cancel</button>
          {error && <span role="alert" className="text-error-600 dark:text-error-400">{error}</span>}
        </form>
      )}
    </section>
  );
}
