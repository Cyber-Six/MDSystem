import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useSettings } from '../../../context/settings-context';
import StaffLayout from '../StaffLayout';

jest.mock('../../../context/settings-context', () => ({ useSettings: jest.fn() }));
jest.mock('../StaffSidebar', () => ({ isExpanded, onToggleExpand }) => (
  <button onClick={onToggleExpand}>{isExpanded ? 'Expanded' : 'Collapsed'}</button>
));
jest.mock('../StaffTopBar', () => () => null);

let root;
let container;
let originalWidth;
let originalActEnvironment;

beforeEach(() => {
  originalWidth = window.innerWidth;
  originalActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.removeItem('staff_sidebar_expanded');
  window.innerWidth = 1024;
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  localStorage.removeItem('staff_sidebar_expanded');
  window.innerWidth = originalWidth;
  global.IS_REACT_ACT_ENVIRONMENT = originalActEnvironment;
});

function render(compactSidebar) {
  useSettings.mockReturnValue({ settings: { compactSidebar } });
  act(() => root.render(<StaffLayout />));
}

test('expands the desktop sidebar again when the saved minimize option is disabled', () => {
  render(false);
  expect(container.textContent).toBe('Expanded');
  render(true);
  expect(container.textContent).toBe('Collapsed');
  render(false);
  expect(container.textContent).toBe('Expanded');
  expect(localStorage.getItem('staff_sidebar_expanded')).toBe('true');
});

test('keeps the manual desktop state across settings renders and temporary narrow layouts', () => {
  render(false);
  act(() => container.querySelector('button').click());
  render(false);
  expect(container.textContent).toBe('Collapsed');
  act(() => container.querySelector('button').click());

  act(() => {
    window.innerWidth = 600;
    window.dispatchEvent(new Event('resize'));
  });
  expect(container.textContent).toBe('Collapsed');
  expect(localStorage.getItem('staff_sidebar_expanded')).toBe('true');

  act(() => {
    window.innerWidth = 1024;
    window.dispatchEvent(new Event('resize'));
  });
  expect(container.textContent).toBe('Expanded');
});
