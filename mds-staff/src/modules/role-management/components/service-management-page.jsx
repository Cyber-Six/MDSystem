import Schedules from './schedules';
import React, { useState } from 'react';
import ServiceManagement from './service-management';
import RecordCatalogManagement from './record-catalog-management';
import { SERVICE_TABS, serviceSectionsTutorial } from './service-tabs';

export default function ServiceManagementPage({ tab: controlledTab }) {
  const [internalTab, setTab] = useState('documents');
  const isStandalone = controlledTab === undefined;
  const tab = controlledTab ?? internalTab;

  return <div data-tutorial-view={isStandalone ? 'management-services' : undefined} className="space-y-3">
    {isStandalone && <div {...serviceSectionsTutorial} role="tablist" aria-label="Service management sections" className="flex h-8 w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-md bg-neutral-100 p-0.5 dark:bg-neutral-700/50">
      {SERVICE_TABS.map(item => <button key={item.id} id={`service-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`service-panel-${item.id}`} onClick={() => setTab(item.id)} className={`flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 ${tab === item.id ? 'bg-white text-secondary-800 shadow-sm dark:bg-neutral-600 dark:text-white' : 'text-secondary-500 hover:text-secondary-700 dark:text-neutral-400 dark:hover:text-neutral-300'}`}>
        {item.label}
      </button>)}
    </div>}
    <div data-tutorial-view={`management-service-${tab}`} id={`service-panel-${tab}`} role={isStandalone ? 'tabpanel' : 'region'} aria-labelledby={`service-tab-${tab}`} className="min-w-0">
      {tab === 'documents' && <ServiceManagement />}
      {tab === 'programs' && <RecordCatalogManagement catalogType="programs" />}
      {tab === 'schedules' && <Schedules />}
      {tab === 'catalogs' && <RecordCatalogManagement catalogType="catalogs" />}
    </div>
  </div>;
}
