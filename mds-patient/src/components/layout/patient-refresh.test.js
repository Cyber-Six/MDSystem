import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { canStartRefresh, refreshPatientModule, usePatientRefresh } from './patient-refresh';

test('uses only the mounted module handler and awaits its work', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const original = jest.fn();
  const active = jest.fn(async () => 'updated');
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  function Module({ refresh }) {
    usePatientRefresh(refresh);
    return null;
  }
  try {
    act(() => root.render(<Module refresh={original} />));
    act(() => root.render(<Module refresh={active} />));
    await expect(refreshPatientModule()).resolves.toEqual([{ status: 'fulfilled', value: 'updated' }]);
    expect(original).not.toHaveBeenCalled();
    expect(active).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
  await expect(refreshPatientModule()).resolves.toEqual([]);
});

test('rejects gestures inside a nested scroller, a control, or a scrolled main area', () => {
  const area = document.createElement('main');
  area.innerHTML = '<p>Content</p><div style="overflow-y:auto"><span>Nested list</span></div><button>Control</button>';
  const nested = area.querySelector('div');
  Object.defineProperties(nested, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
  expect(canStartRefresh(area.querySelector('p'), area)).toBe(true);
  expect(canStartRefresh(area.querySelector('span'), area)).toBe(false);
  expect(canStartRefresh(area.querySelector('button'), area)).toBe(false);
  area.scrollTop = 20;
  expect(canStartRefresh(area.querySelector('p'), area)).toBe(false);
});
