import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AnalyticsFilterBar from './analytics-filter-bar';
import { fetchFilterOptions } from '../analytics-service';

jest.mock('../analytics-service', () => ({
  PERIOD_PRESETS: [{ value: 'hourly', label: 'Hourly' }, { value: 'weekly', label: 'Weekly' }],
  BRANCHES: [{ value: 'Both', label: 'All branches' }, { value: 'Manila', label: 'Manila' }],
  toLocalDateString: () => '2026-07-12',
  fetchFilterOptions: jest.fn(),
}));

let root, container, props;
const find = selector => document.querySelector(selector);
const byText = text => [...document.querySelectorAll('button,[role=option]')].find(node => node.textContent === text);
const click = target => act(() => (typeof target === 'string' ? byText(target) : target).click());
const render = overrides => act(() => root.render(<AnalyticsFilterBar {...props} {...overrides} />));
const openDates = () => click(find('[aria-haspopup=dialog]'));

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  props = {
    range: { startDate: '2026-07-06', endDate: '2026-07-12' }, grouping: 'weekly',
    branch: 'Both', allowedBranches: ['Both', 'Manila'], filterOptions: { sexes: ['Female', 'Male'] },
    onApply: jest.fn(), onRangeChange: jest.fn(), onGroupingChange: jest.fn(),
  };
  render();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test('reversed endpoints across months stay in draft until Apply', () => {
  openDates();
  click(find('[aria-label="12 Jul 2026"]'));
  click(find('[aria-label="Previous month"]'));
  click(find('[aria-label="29 Jun 2026"]'));
  expect(props.onRangeChange).not.toHaveBeenCalled();
  click('Apply range');
  expect(props.onRangeChange).toHaveBeenCalledWith({ startDate: '2026-06-29', endDate: '2026-07-12' });
  expect(find('[role=dialog]')).toBeNull();
});

test('cancel discards a preset and a single click can select one day', () => {
  openDates();
  click('Last 30 days');
  click('Cancel');
  expect(props.onRangeChange).not.toHaveBeenCalled();
  openDates();
  click(find('[aria-label="1 Jul 2026"]'));
  click('Apply range');
  expect(props.onRangeChange).toHaveBeenCalledWith({ startDate: '2026-07-01', endDate: '2026-07-01' });
});

test('grouping menu supports keyboard selection and inclusive hourly bounds', () => {
  click('Group byWeekly');
  const key = key => act(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  key('ArrowUp');
  key('Enter');
  expect(props.onGroupingChange).toHaveBeenCalledWith('hourly');
  const day = { startDate: '2026-07-12', endDate: '2026-07-12' };
  expect(props.onRangeChange).toHaveBeenCalledWith(day);
  render({ grouping: 'hourly', range: day });
  openDates();
  click('First00:00');
  click('08:00');
  click('Last23:00');
  click('07:00');
  expect(byText('Apply range').disabled).toBe(true);
  click('Last07:00');
  click('11:00');
  click('Apply range');
  expect(props.onRangeChange).toHaveBeenLastCalledWith({ startDate: '2026-07-12T08:00:00', endDate: '2026-07-12T11:59:59.999' });
});

test('restricted branch survives clearing chips and population changes clear incompatible fields', () => {
  render({ branch: 'Manila', allowedBranches: ['Manila'], filters: { departmentId: '12' } });
  click('Filters1');
  expect(byText('BranchManila').disabled).toBe(true);
  click('PopulationStudents and employees');
  click('Students');
  expect(props.onApply).not.toHaveBeenCalled();
  click('Apply filters');
  expect(props.onApply).toHaveBeenCalledWith(expect.objectContaining({ departmentId: '', population: 'Student' }));
  click('Clear all');
  expect(props.onApply).toHaveBeenLastCalledWith(expect.objectContaining({ branch: 'Manila', departmentId: '' }));
});

test('previewing a branch loads its own catalog and dismissal leaves the report alone', async () => {
  fetchFilterOptions.mockResolvedValue({ programs: [{ id: 3, label: 'Example program' }] });
  click('Filters');
  click('BranchAll branches');
  await act(async () => byText('Manila').click());
  expect(fetchFilterOptions).toHaveBeenCalledWith('Manila');
  click('Student programAll');
  click('Example program');
  click(find('[aria-label=Close]'));
  expect(props.onApply).not.toHaveBeenCalled();
});
