import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState } from 'react';
import ServiceManagement from './service-management';
import RecordCatalogManagement from './record-catalog-management';

const tabs = [
  { id: 'documents', label: 'Document' },
  { id: 'programs', label: 'Program' },
  { id: 'catalogs', label: 'Catalog' },
];

export default function ServiceManagementPage() {
  const [tab, setTab] = useState('documents');
  return <div data-tutorial-view="management-services" className="space-y-5">
    <div {...tutorialStep("sections", "Service management", "Choose settings for document labels, school programs, or clinical record catalogs.")} role="tablist" aria-label="Service management sections" className="flex w-fit flex-wrap gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-900">
      {tabs.map(item => <button key={item.id} id={`service-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`service-panel-${item.id}`} onClick={() => setTab(item.id)} className={`min-h-10 rounded-md px-4 text-sm font-medium transition-colors ${tab === item.id ? 'bg-primary-500 text-white shadow-sm' : 'text-secondary-600 hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-800'}`}>
        {item.label}
      </button>)}
    </div>
    <div data-tutorial-view={`management-service-${tab}`} id={`service-panel-${tab}`} role="tabpanel" aria-labelledby={`service-tab-${tab}`}>
      {tab === 'documents' && <ServiceManagement />}
      {tab === 'programs' && <RecordCatalogManagement catalogType="programs" />}
      {tab === 'catalogs' && <RecordCatalogManagement catalogType="catalogs" />}
    </div>
  </div>;
}
