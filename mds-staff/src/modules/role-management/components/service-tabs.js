import { tutorialStep } from '../../../tutorial/tutorial-steps';

// Service Management sections (shared by the page tabs and the panel)
export const SERVICE_TABS = [
  { id: 'documents', label: 'Document' },
  { id: 'programs', label: 'Program' },
  { id: 'catalogs', label: 'Catalog' },
];

export const serviceSectionsTutorial = tutorialStep(
  'sections',
  'Service management',
  'Choose settings for document labels, school programs, or clinical record catalogs.',
);
