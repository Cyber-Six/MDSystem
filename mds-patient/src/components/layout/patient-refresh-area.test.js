import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import PatientRefreshArea from './patient-refresh-area';
import { usePatientRefresh } from './patient-refresh';

jest.mock('./patient-refresh-area.css', () => ({}));

test('shows drag, release and loading feedback without refreshing a cancelled pull', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const main = createRef();
  let finish;
  const reload = jest.fn(() => new Promise(resolve => { finish = resolve; }));
  function Content() {
    usePatientRefresh(reload);
    return <p>Content</p>;
  }
  function touch(type, y) {
    const point = { clientX: 20, clientY: y };
    const event = Object.assign(new Event(type, { bubbles: true }), {
      touches: ['touchend', 'touchcancel'].includes(type) ? [] : [point],
      changedTouches: [point],
    });
    act(() => main.current.dispatchEvent(event));
  }
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    act(() => root.render(<PatientRefreshArea mainRef={main}><Content /></PatientRefreshArea>));
    const indicator = main.current.querySelector('.patient-refresh-indicator');
    touch('touchstart', 100);
    touch('touchmove', 120);
    expect(indicator.dataset.visible).toBe('true');
    expect(indicator.textContent).toBe('Pull to refresh');
    touch('touchcancel', 120);
    expect(indicator.dataset.visible).toBe('false');
    expect(reload).not.toHaveBeenCalled();

    touch('touchstart', 100);
    touch('touchmove', 175);
    expect(indicator.textContent).toBe('Release to refresh');
    touch('touchend', 175);
    await act(async () => {});
    expect(reload).toHaveBeenCalledTimes(1);
    expect(indicator.textContent).toBe('Refreshing…');
    expect(main.current.querySelector('[role="status"]').textContent).toBe('Refreshing…');
    await act(async () => finish());
    expect(indicator.dataset.visible).toBe('false');
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
