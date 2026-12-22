import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { memo, useState } from 'react';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import AnalyticsTimeline from './analytics-timeline';
import { BRANCHES } from '../analytics-service';

/* Labelled filter pills — same tokens as the Inventory / Notifications / Announcements filters. */
const pillClass = 'flex max-w-full h-7 items-center gap-1.5 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 text-xs focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700';

/**
 * Analytics Filter Bar
 * Controls for branch, period, date range, sex, and department/program filters.
 */
const AnalyticsFilterBar = memo(({
  branch,
  range,
  grouping,
  onRangeChange,
  onGroupingChange,
  sex,
  filters = {},
  filterOptions = {},
  onPopulationChange,
  onProgramChange,
  onPositionChange,
  onAgeGroupChange,
  sexOptions = [],
  allowedBranches,
  onBranchChange,
  onSexChange,
  onDepartmentChange,
  onRefresh,
  loading,
}) => {
  const branchOptions = allowedBranches && allowedBranches.length > 0
    ? BRANCHES.filter((b) => allowedBranches.includes(b.value))
    : BRANCHES;
  const [expanded, setExpanded] = useState(false);
  const detailCount = [filters.ageGroup, filters.programId, filters.departmentId, filters.positionId].filter(Boolean).length;
  const isBranchRestricted = branchOptions.length === 1;

  return (
    <div {...tutorialStep("filters", "Filter the reports", "Select a month, a span of months or a quick range, then choose a branch. Use the other filters to narrow the patient population where available.")}>
      <AnalyticsTimeline branch={branch} range={range} onChange={onRangeChange} grouping={grouping} onGroupingChange={onGroupingChange} />
      <div className="flex flex-wrap items-center gap-1.5">
        <FilterDropdown label="Branch" value={branch} options={branchOptions}
          disabled={isBranchRestricted} onChange={onBranchChange} />
        <FilterDropdown label="Sex" value={sex || ''} onChange={onSexChange}
          options={[{ value: '', label: 'All' }, ...sexOptions.map(label => ({ value: label, label }))]} />
        <FilterDropdown label="Population" value={filters.population || 'All'} onChange={onPopulationChange}
          options={[
            { value: 'All', label: 'Students and employees' },
            { value: 'Student', label: 'Students' },
            { value: 'Employee', label: 'Employees' },
          ]} />

        <button type="button" className={pillClass + ' text-secondary-700 dark:text-neutral-200'}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          {expanded ? 'Fewer filters' : 'More filters'}{detailCount > 0 && ' (' + detailCount + ')'}
        </button>
        {filterOptions.error && <span role="status" className="text-xs text-error-600">Filter options could not be loaded.</span>}

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh data"
          title="Refresh data"
          className="ml-auto grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md border border-neutral-200 bg-neutral-50 text-secondary-500 transition-colors hover:bg-neutral-100 hover:text-secondary-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-600 dark:hover:text-white"
        >
          <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} />
        </button>
      </div>
      {expanded && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <CatalogFilter label="Age group" value={filters.ageGroup} onChange={onAgeGroupChange}
            options={filterOptions.ageGroups?.map(label => ({ id: label, label }))} />
          {filters.population !== 'Employee' && <CatalogFilter label="Student program" value={filters.programId}
            onChange={onProgramChange} options={filterOptions.programs} />}
          {filters.population !== 'Student' && <>
            <CatalogFilter label="Employee department" value={filters.departmentId}
              onChange={onDepartmentChange} options={filterOptions.departments} />
            <CatalogFilter label="Employee position" value={filters.positionId}
              onChange={onPositionChange} options={filterOptions.positions} />
          </>}
          {filters.programId && (filters.departmentId || filters.positionId) &&
            <span className="text-xs text-neutral-500">Includes matching students and employees.</span>}
        </div>
      )}
    </div>
  );
});

AnalyticsFilterBar.displayName = 'AnalyticsFilterBar';

export default AnalyticsFilterBar;

function CatalogFilter({ label, value, onChange, options = [] }) {
  return (
    <FilterDropdown label={label} value={String(value ?? '')} onChange={onChange}
      disabled={!options.length}
      options={[{ value: '', label: 'All' }, ...options.map(item => ({ value: String(item.id), label: item.label }))]} />
  );
}
