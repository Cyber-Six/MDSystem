import React from 'react';

/**
 * Underline tabs for second-level navigation (sub-views, branch filters).
 * Matches the branch tabs used in the inventory module.
 * @param {Array<{key: string, label: string}>} tabs
 * @param {string} activeKey
 * @param {Function} onChange - called with the tab key
 */
const UnderlineTabs = ({ tabs = [], activeKey, onChange, ariaLabel = 'Sub-sections', className = '' }) => (
  <div className={`flex overflow-x-auto overflow-y-hidden ${className}`} role="group" aria-label={ariaLabel}>
    {tabs.map((tab) => {
      const active = tab.key === activeKey;
      return (
        <button
          key={tab.key}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(tab.key)}
          className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${
            active
              ? 'border-primary-500 text-primary-600 dark:text-primary-400'
              : 'border-transparent text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300'
          }`}
        >
          {tab.label}
        </button>
      );
    })}
  </div>
);

export default UnderlineTabs;
