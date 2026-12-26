import React from 'react';
import SegmentedTabs from '../../../components/ui/SegmentedTabs';
import SystemStatus from './system-status';
import Schedules from './schedules';
import ServiceManagement from './service-management';
import RecordCatalogManagement from './record-catalog-management';
import { SYSTEM_SCHEDULES_TAB } from './service-tabs';

export default function ServiceManagementPage({ section, catalogTabs, catalogTab, onCatalogChange }) {
  if (section === 'status') return <SystemStatus />;
  if (section === SYSTEM_SCHEDULES_TAB.key) {
    return (
      <div role="region" aria-labelledby="service-tab-schedules" data-tutorial-view="management-service-schedules">
        <Schedules />
      </div>
    );
  }

  const { key, label } = catalogTab;
  return (
    <div className="space-y-4">
      <SegmentedTabs
        tabs={catalogTabs}
        activeKey={key}
        onChange={onCatalogChange}
        ariaLabel="System catalog sections"
      />
      <div role="region" aria-label={label} data-tutorial-view={`management-service-${key}`}>
        {key === 'documents'
          ? <ServiceManagement />
          : <RecordCatalogManagement key={key} catalogType={key} />}
      </div>
    </div>
  );
}
