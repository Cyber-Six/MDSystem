import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AnalyticsTimeline from './analytics-timeline';
import AnalyticsFilterBar from './analytics-filter-bar';
import { fetchFilterOptions } from '../analytics-service';

jest.mock('../analytics-service', () => ({
  PERIOD_PRESETS: [{ value: 'hourly', label: 'Hourly' }, { value: 'weekly', label: 'Weekly' }],
  BRANCHES: [{ value: 'Both', label: 'All branches' }, { value: 'Manila', label: 'Manila' }],
  fetchAnalyticsDateBounds: jest.fn().mockResolvedValue({ startDate: '2010-02-03', endDate: '2026-07-11' }),
  toLocalDateString: () => '2026-07-12',
  fetchFilterOptions: jest.fn(),
}));

let root, container, props;
const find = selector => document.querySelector(selector);
const byText = text => [...document.querySelectorAll('[role=option]'), ...document.querySelectorAll('button')]
  .find(node => node.textContent === text);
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

function WeeklyReport() {
  const [range, setRange] = useState({ startDate: '2026-07-06', endDate: '2026-07-12' });
  return <AnalyticsTimeline range={range} onChange={setRange} grouping="weekly" />;
}

function AutoReport() {
  const [range, setRange] = useState({ startDate: '2026-07-12', endDate: '2026-07-12' });
  const [grouping, setGrouping] = useState('auto');
  return <AnalyticsTimeline branch="Manila" range={range} onChange={setRange} grouping={grouping} onGroupingChange={setGrouping} />;
}

test('quick ranges show their automatic scales and Max uses the recorded date bounds', async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const button = label => [...container.querySelectorAll('button')].find(item => item.textContent === label);
  try {
    act(() => root.render(<AutoReport />));
    act(() => button('30 days').click());
    expect(container.querySelectorAll('[aria-label="four-periods periods"] button')).toHaveLength(4);
    expect(container.textContent).toContain('13 Jun 2026');
    act(() => [...container.querySelectorAll('button')].find(item => item.textContent.startsWith('Group by')).click());
    expect([...document.querySelectorAll('[role=option]')].map(option => option.textContent)).toEqual(['Auto (Four periods)', 'Hourly', 'Weekly']);
    act(() => [...document.querySelectorAll('[role=option]')].find(item => item.textContent === 'Hourly').click());
    act(() => container.querySelector('[aria-label="Previous day"]').click());
    expect(container.textContent).toContain('12 Jul 2026');
    expect(container.querySelectorAll('[aria-label="hourly periods"] button')).toHaveLength(24);
    act(() => button('1 day').click());
    expect(container.querySelectorAll('[aria-label="six-hour periods"] button')).toHaveLength(4);
    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect(container.textContent).toContain('12 Jul 2026');
    act(() => button('3 months').click());
    const periods = container.querySelectorAll('[aria-label="biweekly periods"] button');
    expect(periods[0].textContent).toBe('1 May – 14 May');
    expect(periods[periods.length - 1].textContent).toBe('10 Jul – 12 Jul');
    await act(async () => button('Max').click());
    expect(container.textContent).toContain('02-03-2010 - 07-11-2026');
    expect(container.querySelector('[aria-live="polite"]').textContent).toContain('3 Feb 2010 – 11 Jul 2026');
    expect(button('Max').getAttribute('aria-pressed')).toBe('true');
    expect(button('3 months').getAttribute('aria-pressed')).toBe('false');
    expect(button('Year to date')).toBeUndefined();
  } finally { act(() => root.unmount()); container.remove(); }
});

test('double-click starts a span and the next period completes it', () => {
  jest.useFakeTimers();
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    act(() => root.render(<AutoReport />));
    act(() => [...container.querySelectorAll('button')].find(button => button.textContent === '7 days').click());
    const periods = () => [...container.querySelectorAll('[aria-label="daily periods"] button')];
    act(() => {
      periods()[1].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      periods()[1].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      periods()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      jest.runAllTimers();
    });
    expect(container.textContent).toContain('choose the last period');
    act(() => periods()[4].click());
    expect(container.textContent).toContain('7 Jul 2026 – 10 Jul 2026');
    expect(container.textContent).not.toContain('choose the last period');
  } finally { act(() => root.unmount()); container.remove(); jest.useRealTimers(); }
});

test('selecting a week or span keeps the six visible weeks in place until navigation', () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const weeks = () => [...container.querySelectorAll('[aria-label="weekly periods"] button')];
  const labels = () => weeks().map(button => button.textContent);
  const click = button => act(() => button.click());
  try {
    act(() => root.render(<WeeklyReport />));
    const initial = labels();
    expect(initial).toHaveLength(6);
    click(weeks()[1]);
    expect(labels()).toEqual(initial);
    expect(weeks()[1].getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('8 Jun 2026 – 14 Jun 2026');
    click([...container.querySelectorAll('button')].find(button => button.textContent === 'Select span'));
    click(weeks()[3]);
    click(weeks()[0]);
    expect(labels()).toEqual(initial);
    expect(container.textContent).toContain('1 Jun 2026 – 28 Jun 2026');
    click(container.querySelector('[aria-label="Previous six weeks"]'));
    expect(labels()).not.toEqual(initial);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
