import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AnalyticsTimeline from './analytics-timeline';

jest.mock('../analytics-service', () => ({
  fetchAnalyticsDateBounds: jest.fn().mockResolvedValue({ startDate: '2010-02-03', endDate: '2026-07-11' }),
  PERIOD_PRESETS: [{ value: 'weekly', label: 'Weekly' }, { value: 'hourly', label: 'Hourly' }],
  toLocalDateString: () => '2026-07-12',
}));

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
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = label => [...container.querySelectorAll('button')].find(item => item.textContent === label);
  try {
    act(() => root.render(<AutoReport />));
    act(() => button('30 days').click());
    expect(container.querySelectorAll('[aria-label="four-periods periods"] button')).toHaveLength(4);
    expect(container.textContent).toContain('13 Jun 2026');
    const select = container.querySelector('select');
    act(() => {
      select.value = 'hourly';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    act(() => container.querySelector('[aria-label="Previous day"]').click());
    expect(container.textContent).toContain('13 Jun 2026');
    expect(container.querySelectorAll('[aria-label="hourly periods"] button')).toHaveLength(24);
    act(() => button('1 day').click());
    expect(select.value).toBe('auto');
    expect(container.querySelectorAll('[aria-label="six-hour periods"] button')).toHaveLength(4);
    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect([...select.options].map(option => option.value)).toEqual(['auto', 'weekly', 'hourly']);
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
  } finally { act(() => root.unmount()); }
});

test('double-click starts a span and the next period completes it', () => {
  jest.useFakeTimers();
  const container = document.createElement('div');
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
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});

test('selecting a week or span keeps the six visible weeks in place until navigation', () => {
  const container = document.createElement('div');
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
  }
});
