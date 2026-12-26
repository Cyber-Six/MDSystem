import { tutorialStep } from '../../../tutorial/tutorial-steps';

export const SYSTEM_STATUS_TAB = { key: 'status', label: 'System Status' };
export const SYSTEM_CATALOG_TAB = { key: 'system-catalog', label: 'System Catalog' };
export const SYSTEM_SCHEDULES_TAB = { key: 'schedules', label: 'System Schedules' };

export const CATALOG_TABS = [
  { key: 'documents', label: 'Document Catalog', permission: 'labels_allow_view' },
  { key: 'catalogs', label: 'Record Catalog', permission: 'catalogs_allow_view' },
  { key: 'programs', label: 'Student Catalog', permission: 'programs_allow_view' },
  { key: 'employees', label: 'Employee Catalog', permission: 'catalogs_allow_view' },
];

export const serviceSectionsTutorial = tutorialStep(
  'sections',
  'Service management',
  'Review service health in System Status, manage record choices in System Catalog, or check scheduled jobs in System Schedules when available.',
);
