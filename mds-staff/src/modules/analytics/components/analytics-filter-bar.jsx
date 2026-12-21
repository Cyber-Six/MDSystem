import React, { memo, useEffect, useState } from 'react';
import { RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import AnalyticsTimeline from './analytics-timeline';
import AnalyticsPopover, { control, primary, quiet } from './analytics-popover';
import { BRANCHES, fetchFilterOptions } from '../analytics-service';

const emptyCatalog = { programId: '', departmentId: '', positionId: '' };
const all = { value: '', label: 'All' };
const labels = (items = []) => [all, ...items.map(label => ({ value: label, label }))];
const catalog = (items = []) => [all, ...items.map(item => ({ value: String(item.id), label: item.label }))];

function fieldsFor(branches, options, population) {
  return [
    ['branch', 'Branch', branches],
    ['population', 'Population', [
      { value: 'All', label: 'Students and employees' },
      { value: 'Student', label: 'Students' },
      { value: 'Employee', label: 'Employees' },
    ]],
    ['sex', 'Sex', labels(options.sexes)],
    ['ageGroup', 'Age group', labels(options.ageGroups)],
    ...(population === 'Employee' ? [] : [['programId', 'Student program', catalog(options.programs)]]),
    ...(population === 'Student' ? [] : [
      ['departmentId', 'Employee department', catalog(options.departments)],
      ['positionId', 'Employee position', catalog(options.positions)],
    ]),
  ];
}

function update(values, key, value) {
  const next = { ...values, [key]: value };
  if (key === 'branch') return { ...next, ...emptyCatalog };
  if (key === 'population' && value === 'Employee') next.programId = '';
  if (key === 'population' && value === 'Student') {
    next.departmentId = '';
    next.positionId = '';
  }
  return next;
}

function FilterEditor({ current, defaults, branches, filterOptions, onApply, close }) {
  const [draft, setDraft] = useState(current);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (draft.branch === current.branch) return undefined;
    let active = true;
    fetchFilterOptions(draft.branch).then(options => {
      if (active) setPreview({ branch: draft.branch, options });
    }).catch(() => {
      if (active) setPreview({ branch: draft.branch, options: { error: true } });
    });
    return () => { active = false; };
  }, [draft.branch, current.branch]);

  const options = draft.branch === current.branch ? filterOptions :
    preview?.branch === draft.branch ? preview.options : {};
  return <>
    <div className="grid gap-1.5">
      {fieldsFor(branches, options, draft.population).map(([key, label, choices]) =>
        <FilterDropdown key={key} compactBlue label={label} value={draft[key]} options={choices}
          disabled={choices.length < 2} onChange={value => setDraft(update(draft, key, value))} />)}
      {options.error && <span role="alert" className="text-error-600 dark:text-error-400">Filter options could not be loaded.</span>}
      {!Object.keys(options).length && <span role="status">Loading options...</span>}
      {draft.programId && (draft.departmentId || draft.positionId) &&
        <span className="text-xs">Includes matching students and employees.</span>}
    </div>
    <div className="mt-2 flex justify-between gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-700">
      <button type="button" className={quiet} onClick={() => setDraft(defaults)}>Reset all</button>
      <button type="button" className={primary} onClick={() => { onApply(draft); close(); }}>Apply filters</button>
    </div>
  </>;
}

const AnalyticsFilterBar = memo(function AnalyticsFilterBar({
  branch, range, grouping, onRangeChange, onGroupingChange, filters, filterOptions,
  allowedBranches, onApply, onRefresh, loading,
}) {
  const branches = BRANCHES.filter(item => allowedBranches.includes(item.value));
  const defaults = { branch: branches[0]?.value ?? branch, population: 'All', ageGroup: '', sex: '', ...emptyCatalog };
  const current = { ...defaults, ...filters, branch };
  const chips = fieldsFor(branches, filterOptions, current.population)
    .filter(([key]) => current[key] !== defaults[key]);

  return (
    <div {...tutorialStep('filters', 'Filter the reports', 'Open the calendar to select dates. Group by changes the chart interval. Open Filters to narrow the branch or patient population.')}
      className="text-secondary-800 dark:text-neutral-100">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <AnalyticsTimeline range={range} onChange={onRangeChange} grouping={grouping} onGroupingChange={onGroupingChange} />
        <div className="ml-auto flex items-center gap-2">
          {branches.length === 1 && <span className="text-xs">{branches[0].label}</span>}
          <AnalyticsPopover title="Filters" trigger={<>
            <SlidersHorizontal size={16} />Filters
            {chips.length > 0 && <span className="rounded-full bg-navigation px-1.5 text-xs font-semibold text-[#fff]">{chips.length}</span>}
          </>}>
            {close => <FilterEditor key={branch} current={current} defaults={defaults} branches={branches}
              filterOptions={filterOptions} onApply={onApply} close={close} />}
          </AnalyticsPopover>
          <button type="button" onClick={onRefresh} disabled={loading} aria-label="Refresh data" title="Refresh data"
            className={control + ' w-8 !px-0 disabled:opacity-60'}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : ''} />
          </button>
        </div>
      </div>
      {chips.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2">
        {chips.map(([key, label, choices]) => {
          const text = choices.find(item => item.value === current[key])?.label || current[key];
          return <button type="button" key={key} aria-label={'Remove ' + label + ' ' + text}
            onClick={() => onApply(update(current, key, defaults[key]))}
            className="inline-flex min-h-8 max-w-full items-center gap-2 rounded-full bg-neutral-100 px-3 text-xs hover:bg-neutral-200 dark:bg-neutral-700 dark:hover:bg-neutral-600">
            <span className="truncate">{text}</span><X size={14} className="shrink-0" />
          </button>;
        })}
        <button type="button" className="min-h-8 px-2 text-xs font-medium underline underline-offset-4" onClick={() => onApply(defaults)}>Clear all</button>
      </div>}
    </div>
  );
});

export default AnalyticsFilterBar;
