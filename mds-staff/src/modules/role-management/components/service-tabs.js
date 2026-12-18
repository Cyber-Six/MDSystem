import { tutorialStep } from '../../../tutorial/tutorial-steps';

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
  'Open System Catalog to manage record choices, or System Schedules to manage time-based jobs and patient account schedules.',
);
