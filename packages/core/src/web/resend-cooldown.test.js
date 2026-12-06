import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import useResendCooldown from './resend-cooldown';

test('counts down from the larger of the minimum and server cooldown and handles elapsed time', () => {
  jest.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let cooldown;
  function View() { cooldown = useResendCooldown(); return <span>{cooldown.secondsRemaining}</span>; }
  try {
    act(() => root.render(<View />));
    act(() => cooldown.startCooldown(29, 30));
    expect(host.textContent).toBe('30');
    act(() => jest.advanceTimersByTime(29000));
    expect(host.textContent).toBe('1');
    act(() => jest.advanceTimersByTime(1000));
    expect(host.textContent).toBe('0');
    act(() => cooldown.startCooldown(47, 30));
    expect(host.textContent).toBe('47');
    act(() => cooldown.startCooldown(12));
    expect(host.textContent).toBe('12');
  } finally {
    act(() => root.unmount()); host.remove(); jest.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
