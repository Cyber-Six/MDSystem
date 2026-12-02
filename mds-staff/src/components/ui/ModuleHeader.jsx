import React, { useEffect } from 'react';
import { usePageCrumb } from '../layout/page-crumb-context';

/**
 * Shared page header for staff modules: title + description on the left,
 * section tabs on the right. Keeps tab size and spacing identical across modules.
 * @param {string} title
 * @param {string} description
 * @param {Array<{key: string, label: string, icon?: React.ReactNode, badge?: number}>} tabs
 * @param {string} activeKey
 * @param {Function} onChange - called with the tab key
 * @param {string} ariaLabel - accessible name for the tab group
 * @param {React.ReactNode} actions - optional buttons shown on the right (after the tabs)
 */
const ModuleHeader = ({ title, description, tabs = [], activeKey, onChange, ariaLabel = 'Sections', actions = null }) => {
  const { setCrumb } = usePageCrumb();
  const activeLabel = tabs.find((tab) => tab.key === activeKey)?.label ?? null;

  // Show the active tab as a breadcrumb in the top bar; clear it when leaving the page.
  useEffect(() => {
    setCrumb(activeLabel);
  }, [activeLabel, setCrumb]);
  useEffect(() => () => setCrumb(null), [setCrumb]);

  return (
  <header className="flex flex-wrap items-center justify-between gap-2">
    <div>
      <h1 className="m-0 text-lg font-bold leading-none text-secondary-800 dark:text-white">{title}</h1>
      {description && (
        <p className="mb-0 mt-1 text-xs text-secondary-500 dark:text-neutral-400">{description}</p>
      )}
    </div>
    {tabs.length > 0 && (
      <div className="flex w-fit max-w-full gap-1 rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-700/50" role="group" aria-label={ariaLabel}>
        {tabs.map((tab) => {
          const active = tab.key === activeKey;
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(tab.key)}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${
                active
                  ? 'bg-primary-500 text-white shadow-sm'
                  : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300'
              }`}
            >
              {tab.icon}
              {tab.label}
              {tab.badge > 0 && (
                <span className="ml-1 rounded-full bg-error-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{tab.badge}</span>
              )}
            </button>
          );
        })}
      </div>
    )}
    {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
  </header>
  );
};

export default ModuleHeader;
