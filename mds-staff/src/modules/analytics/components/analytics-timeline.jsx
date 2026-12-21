import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, automaticGrouping, timelinePage, quickRange, rangeError } from '../timeline';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const display = day => dateFormat.format(new Date(day.slice(0, 10))) + (day.length > 10 ? ' ' + day.slice(11, 16) : '');
const control = 'inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-40';
const active = 'bg-secondary-800 text-white dark:bg-primary-400 dark:text-neutral-900';
const idle = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

export default function AnalyticsTimeline({ range, onChange, grouping, onGroupingChange }) {
  const today = toLocalDateString(new Date());
  const [cursor, setCursor] = useState(range.endDate);
  const unit = grouping === 'auto' ? automaticGrouping(range) : grouping;
  const page = timelinePage(unit, cursor);
  const hourly = unit === 'hourly';
  const [draft, setDraft] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const error = draft && rangeError(draft);

  function apply(next, pageCursor = next.endDate) {
    onChange(next);
    setCursor(pageCursor);
    setDraft(null);
    setAnchor(null);
  }

  function changeUnit(next) {
    onGroupingChange(next);
    const endDate = range.endDate.slice(0, 10);
    apply({ startDate: next === 'hourly' ? endDate : range.startDate.slice(0, 10), endDate });
  }

  function pickPeriod(period) {
    if (anchor === 'pick') return setAnchor(period);
    // The weekly cursor anchors the last visible week, independently of the selection.
    const keepPage = unit === 'weekly' && grouping === 'weekly';
    if (!anchor) return apply(period, keepPage ? cursor : period.endDate);
    const [first, last] = period.startDate < anchor.startDate ? [period, anchor] : [anchor, period];
    const next = { startDate: first.startDate, endDate: last.endDate };
    if (!hourly && rangeError(next)) {
      setAnchor(null);
      setDraft(next);
    } else apply(next, keepPage ? cursor : next.endDate);
  }

  return (
    <section aria-label="Report timeline" className="mb-2.5 space-y-2 border-b border-neutral-200 pb-2.5 text-xs text-secondary-800 dark:border-neutral-700 dark:text-neutral-200">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-2 font-semibold tabular-nums" aria-live="polite">
          <CalendarDays className="h-4 w-4 text-secondary-500 dark:text-primary-400" aria-hidden="true" />
          {display(range.startDate)} – {display(range.endDate)}
        </div>
        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Quick ranges">
          {!hourly && WINDOWS.map(([key, label]) => {
            const next = quickRange(key, today);
            const selected = next.startDate === range.startDate && range.endDate === today;
            return <button type="button" key={key} aria-pressed={selected} title={display(next.startDate) + ' – ' + display(today)}
              onClick={() => apply(next)} className={control + ' ' + (selected ? active : idle)}>{label}</button>;
          })}
          {hourly ? <input type="date" aria-label="Report day" value={range.startDate.slice(0, 10)}
            className="rounded border bg-transparent p-1 dark:[color-scheme:dark]" onChange={event => {
              const day = event.target.value;
              if (!rangeError({ startDate: day, endDate: day })) apply({ startDate: day, endDate: day });
            }} /> : <button type="button" aria-expanded={!!draft} className={control + ' ' + (draft ? active : idle)}
            onClick={() => { setDraft(draft ? null : range); setAnchor(null); }}>Custom</button>}
        </div>
        <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 dark:border-neutral-600">
          Timeline
          <select className="h-8 border-0 bg-transparent p-0 text-xs font-semibold dark:bg-neutral-800" value={grouping}
            onChange={event => changeUnit(event.target.value)}>
            <option value="auto">Auto ({automaticGrouping({ startDate: range.startDate.slice(0, 10), endDate: range.endDate.slice(0, 10) })})</option>
            {PERIOD_PRESETS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 font-semibold tabular-nums">
          <button type="button" aria-label={'Previous ' + page.step} className={control + ' ' + idle}
            disabled={!!rangeError({ startDate: page.previous, endDate: page.previous }) || (hourly && !!anchor)}
            onClick={() => setCursor(page.previous)}><ChevronLeft size={15} /></button>
          {page.title}
          <button type="button" aria-label={'Next ' + page.step} className={control + ' ' + idle}
            disabled={!!rangeError({ startDate: page.next, endDate: page.next }) || (hourly && !!anchor)}
            onClick={() => setCursor(page.next)}><ChevronRight size={15} /></button>
        </div>
        <div role="group" aria-label={unit + ' periods'} className={'w-full gap-1 lg:w-auto lg:flex-1 ' + (hourly ? 'grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-12' : 'flex flex-wrap')}>
          {page.items.map(period => {
            const selected = period.endDate >= range.startDate && period.startDate <= (hourly && range.endDate.length === 10 ? range.endDate + 'T23:59:59.999' : range.endDate);
            const edge = selected && !(hourly && range.startDate.length === 10) && (range.startDate >= period.startDate || range.endDate <= period.endDate);
            const highlight = edge ? active : selected ? 'bg-primary-100 text-secondary-900 dark:bg-primary-500/20 dark:text-primary-300' : 'bg-neutral-50 dark:bg-neutral-700/50 ' + idle;
            return <button type="button" key={period.startDate} title={display(period.startDate) + ' – ' + display(period.endDate)} aria-pressed={selected}
              className={control + (hourly ? ' ' : ' flex-auto ') + highlight + (anchor?.startDate === period.startDate ? ' ring-2 ring-primary-500' : '')}
              disabled={!hourly && !!rangeError(period)} onClick={() => pickPeriod(period)}>{period.label}</button>;
          })}
        </div>
        <button type="button" aria-pressed={!!anchor} className={control + ' ml-auto border border-neutral-200 dark:border-neutral-600 ' + idle}
          onClick={() => { setDraft(null); setAnchor(anchor ? null : 'pick'); }}>{anchor ? 'Cancel selection' : 'Select span'}</button>
      </div>
      <p className="text-neutral-500 dark:text-neutral-400">Trends are grouped {unit}. Select a period to filter the report, or select a span for several periods.
        {hourly && ' Appointments, vaccinations and dental procedures use the full day because only dates are recorded.'}</p>
      {anchor && <p role="status">{anchor === 'pick' ? 'Choose the first period.' : 'From ' + display(anchor.startDate) + ' — choose the last period.'}</p>}
      {draft && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (!error) apply(draft); }}>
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
