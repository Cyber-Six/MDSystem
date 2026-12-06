import React from 'react';

const SIZES = {
  md: { track: 'gap-1 rounded-lg p-0.5', button: 'gap-1.5 rounded-md px-3 py-1.5 text-sm' },
  sm: { track: 'gap-0.5 rounded-md p-0.5', button: 'gap-1 rounded px-2.5 py-1 text-xs' },
};

/**
 * Segmented tab strip (gray track, filled active segment).
 * Shared by module section tabs (ModuleHeader), patient record main tabs, and in-panel filters.
 * @param {Array<{key: string, label: string, icon?: React.ReactNode, badge?: number}>} tabs
 * @param {string} activeKey
 * @param {Function} onChange - called with the tab key
 * @param {'md'|'sm'} size
 * @param {'group'|'tablist'} role - use 'tablist' when the strip controls a tabpanel
 */
const SegmentedTabs = React.forwardRef(({
  tabs = [],
  activeKey,
  onChange,
  size = 'md',
  role = 'group',
  ariaLabel = 'Sections',
  className = '',
  tutorial,
  patientRecord = false,
}, ref) => {
  const s = SIZES[size] || SIZES.md;
  const isTablist = role === 'tablist';

  return (
    <div className={`max-w-full overflow-x-auto ${className}`}>
      <div
        {...tutorial}
        ref={ref}
        role={role}
        aria-label={ariaLabel}
        className={`flex w-fit min-w-max bg-neutral-100 dark:bg-neutral-700/50 ${s.track}`}
      >
        {tabs.map((tab) => {
          const active = tab.key === activeKey;
          return (
            <button
              key={tab.key}
              type="button"
              data-tab-id={tab.key}
              {...(isTablist
                ? { role: 'tab', id: `tab-${tab.key}`, 'aria-selected': active, 'aria-controls': `tabpanel-${tab.key}` }
                : { 'aria-pressed': active })}
              onClick={() => onChange(tab.key)}
              className={`flex cursor-pointer items-center whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${s.button} ${
                active
                  ? (patientRecord ? 'bg-primary-500 text-neutral-950 shadow-sm' : 'bg-primary-500 text-white shadow-sm')
                  : (patientRecord ? 'text-secondary-600 hover:text-secondary-900 dark:text-neutral-300 dark:hover:bg-neutral-600 dark:hover:text-white' : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300')
              }`}
            >
              {tab.icon}
              {tab.label}
              {tab.badge > 0 && (
                <span className="ml-1 rounded-full bg-error-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{tab.badge}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});

SegmentedTabs.displayName = 'SegmentedTabs';

export default SegmentedTabs;
