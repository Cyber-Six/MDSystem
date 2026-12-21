import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AnalyticsTimeline from './analytics-timeline';

jest.mock('../analytics-service', () => ({
  PERIOD_PRESETS: [{ value: 'weekly', label: 'Weekly' }],
  toLocalDateString: () => '2026-07-12',
}));

function WeeklyReport() {
  const [range, setRange] = useState({ startDate: '2026-07-06', endDate: '2026-07-12' });
  return <AnalyticsTimeline range={range} onChange={setRange} grouping="weekly" />;
}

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
