import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState } from 'react';
import ServiceManagement from './service-management';
import RecordCatalogManagement from './record-catalog-management';
import { SERVICE_TABS } from './service-tabs';


export default function ServiceManagementPage() {
  const [tab, setTab] = useState('documents');
<<<<<<< HEAD
  return <div className="space-y-4">
    <div role="tablist" aria-label="Service management sections" className="grid w-full max-w-xl grid-cols-3 gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-700 dark:bg-neutral-900">
=======
  return <div data-tutorial-view="management-services" className="space-y-4">
    <div {...tutorialStep("sections", "Service management", "Choose settings for document labels, school programs, or clinical record catalogs.")} role="tablist" aria-label="Service management sections" className="grid w-full max-w-xl grid-cols-3 gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-700 dark:bg-neutral-900">
>>>>>>> 7be3983ebe2034102e8a9820b0a809e98b1a36be
      {tabs.map(item => <button key={item.id} id={`service-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`service-panel-${item.id}`} onClick={() => setTab(item.id)} className={`min-h-10 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 ${tab === item.id ? 'bg-primary-500 text-white shadow-sm' : 'text-secondary-600 hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-800'}`}>
        {item.label}
      </button>)}
    </div>
<<<<<<< HEAD
    <div id={`service-panel-${tab}`} role="tabpanel" aria-labelledby={`service-tab-${tab}`} className="min-w-0">
=======
    <div data-tutorial-view={`management-service-${tab}`} id={`service-panel-${tab}`} role="tabpanel" aria-labelledby={`service-tab-${tab}`} className="min-w-0">
>>>>>>> 7be3983ebe2034102e8a9820b0a809e98b1a36be
      {tab === 'documents' && <ServiceManagement />}
      {tab === 'programs' && <RecordCatalogManagement catalogType="programs" />}
      {tab === 'catalogs' && <RecordCatalogManagement catalogType="catalogs" />}
    </div>
  </div>;
}
