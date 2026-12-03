import React, { useEffect } from 'react';
import { usePageCrumb } from '../layout/page-crumb-context';
import SegmentedTabs from './SegmentedTabs';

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
const ModuleHeader = ({ title, description, tabs = [], activeKey, onChange, ariaLabel = 'Sections', actions = null, tabsTutorial }) => {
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
    {(tabs.length > 0 || actions) && (
      // Tabs and actions share one right-aligned group so tabs never drift to the middle.
      <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
        {tabs.length > 0 && (
          <SegmentedTabs tutorial={tabsTutorial} tabs={tabs} activeKey={activeKey} onChange={onChange} ariaLabel={ariaLabel} />
        )}
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
    )}
  </header>
  );
};

export default ModuleHeader;
