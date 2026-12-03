import { readProgress, saveProgress, tutorialStorageKey } from './progress';
import { tutorialModule } from './tutorial-dom';

beforeEach(() => localStorage.clear());

test('keeps step progress separate for each staff account and merges existing acknowledgments', () => {
  saveProgress('staff-1', ['welcome/start']);
  saveProgress('staff-1', ['dashboard/navigation']);
  saveProgress('staff-2', ['welcome/start']);
  expect([...readProgress('staff-1')]).toEqual(['welcome/start', 'dashboard/navigation']);
  expect([...readProgress('staff-2')]).toEqual(['welcome/start']);
});

test('accepts missing or malformed legacy browser storage', () => {
  expect(readProgress('staff-1').size).toBe(0);
  localStorage.setItem(tutorialStorageKey('staff-1'), '{');
  expect(readProgress('staff-1').size).toBe(0);
  localStorage.setItem(tutorialStorageKey('staff-1'), '["welcome/start", 2]');
  expect([...readProgress('staff-1')]).toEqual(['welcome/start']);
});

test('record changes keep a module scope and role management has its own scope', () => {
  expect(tutorialModule('/patient/record-1')).toBe(tutorialModule('/patient/record-2'));
  expect(tutorialModule('/settings/roles')).toBe('roles');
  expect(tutorialModule('/settings')).toBe('settings');
});
