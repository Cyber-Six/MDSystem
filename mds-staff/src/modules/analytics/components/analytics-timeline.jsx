import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { PERIOD_PRESETS, toLocalDateString } from '../analytics-service';
import { WINDOWS, automaticGrouping, monthRange, quickRange, rangeError } from '../timeline';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const display = day => dateFormat.format(new Date(day));
const control = 'inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-40';
const active = 'bg-secondary-800 text-white dark:bg-primary-400 dark:text-neutral-900';
const idle = 'hover:bg-neutral-100 dark:hover:bg-neutral-700';

export default function AnalyticsTimeline({ range, onChange, grouping, onGroupingChange }) {
  const today = toLocalDateString(new Date());
  const [year, setYear] = useState(Number(range.endDate.slice(0, 4)));
  const [draft, setDraft] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const error = draft && rangeError(draft);

  function apply(next) {
    onChange(next);
    setYear(Number(next.endDate.slice(0, 4)));
    setDraft(null);
    setAnchor(null);
  }

  function pickMonth(month) {
    if (anchor === 'pick') return setAnchor(month);
    if (!anchor) return apply(month);
    const [first, last] = month.startDate < anchor.startDate ? [month, anchor] : [anchor, month];
    const next = { startDate: first.startDate, endDate: last.endDate };
    if (rangeError(next)) {
      setAnchor(null);
      setDraft(next);
    } else apply(next);
  }

  return (
    <section aria-label="Report timeline" className="mb-2.5 space-y-2 border-b border-neutral-200 pb-2.5 text-xs text-secondary-800 dark:border-neutral-700 dark:text-neutral-200">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-2 font-semibold tabular-nums" aria-live="polite">
          <CalendarDays className="h-4 w-4 text-secondary-500 dark:text-primary-400" aria-hidden="true" />
          {display(range.startDate)} – {display(range.endDate)}
        </div>
        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Quick ranges">
          {WINDOWS.map(([key, label]) => {
            const next = quickRange(key, today);
            const selected = next.startDate === range.startDate && range.endDate === today;
            return <button type="button" key={key} aria-pressed={selected} title={display(next.startDate) + ' – ' + display(today)}
              onClick={() => apply(next)} className={control + ' ' + (selected ? active : idle)}>{label}</button>;
          })}
          <button type="button" aria-expanded={!!draft} className={control + ' ' + (draft ? active : idle)}
            onClick={() => { setDraft(draft ? null : range); setAnchor(null); }}>Custom</button>
        </div>
        <label className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 dark:border-neutral-600">
          Group by
          <select className="h-8 border-0 bg-transparent p-0 text-xs font-semibold dark:bg-neutral-800" value={grouping}
            onChange={event => onGroupingChange(event.target.value)}>
            <option value="auto">Auto ({automaticGrouping(range)})</option>
            {PERIOD_PRESETS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 font-semibold tabular-nums">
          <button type="button" aria-label="Previous year" className={control + ' ' + idle} disabled={year <= 1000}
            onClick={() => setYear(year - 1)}><ChevronLeft size={15} /></button>
          {year}
          <button type="button" aria-label="Next year" className={control + ' ' + idle} disabled={year >= 9999}
            onClick={() => setYear(year + 1)}><ChevronRight size={15} /></button>
        </div>
        <div role="group" aria-label={'Months in ' + year} className="order-last grid w-full grid-cols-6 gap-1 sm:grid-cols-12 lg:order-none lg:w-auto lg:flex-1">
          {months.map((name, index) => {
            const month = monthRange(year, index);
            const selected = month.endDate >= range.startDate && month.startDate <= range.endDate;
            const edge = selected && (range.startDate >= month.startDate || range.endDate <= month.endDate);
            const highlight = edge ? active : selected ? 'bg-primary-100 text-secondary-900 dark:bg-primary-500/20 dark:text-primary-300' : 'bg-neutral-50 dark:bg-neutral-700/50 ' + idle;
            return <button type="button" key={name} aria-label={name + ' ' + year} aria-pressed={selected}
              className={control + ' ' + highlight + (anchor?.startDate === month.startDate ? ' ring-2 ring-primary-500' : '')}
              onClick={() => pickMonth(month)}>{name}</button>;
          })}
        </div>
        <button type="button" aria-pressed={!!anchor} className={control + ' ml-auto border border-neutral-200 dark:border-neutral-600 ' + idle}
          onClick={() => { setDraft(null); setAnchor(anchor ? null : 'pick'); }}>{anchor ? 'Cancel selection' : 'Select span'}</button>
      </div>
      {anchor && <p role="status">{anchor === 'pick' ? 'Choose the first month.' : 'From ' + display(anchor.startDate) + ' — choose the other month. You can switch years.'}</p>}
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
