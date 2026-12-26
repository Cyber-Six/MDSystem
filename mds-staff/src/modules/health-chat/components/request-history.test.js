import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RequestHistory from './request-history';

test('each request has a line that previews just that request and opens it directly', () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const onSelect = jest.fn();
  const tickets = Array.from({ length: 19 }, (_, i) => ({
    id: String(i + 1), purpose: `Visit number ${i + 1}`, status: 'Closed', session_start: '2026-12-15T12:00:00Z',
  })).reverse();
  try {
    act(() => root.render(<RequestHistory tickets={tickets} current={2} onSelect={onSelect} />));
    const lines = host.querySelectorAll('button');
    expect(lines).toHaveLength(19);
    expect(lines[0].getAttribute('aria-label')).toContain('#1');
    expect(lines[18].getAttribute('aria-label')).toContain('#19');
    expect(tickets[0].id).toBe('19');
    expect(lines[1].getAttribute('aria-current')).toBe('true');
    const hover = line => act(() => line.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    hover(lines[1]);
    expect(host.textContent).toContain('Visit number 2');
    expect(host.textContent).toContain('Dec');
    hover(lines[18]);
    expect(host.textContent).toContain('Visit number 19');
    expect(host.textContent).not.toContain('Visit number 2');
    expect(onSelect).not.toHaveBeenCalled();
    act(() => lines[18].click());
    expect(onSelect).toHaveBeenCalledWith('19');
    expect(host.textContent).toBe('');
    act(() => lines[0].focus());
    expect(host.textContent).toContain('Visit number 1');
    act(() => lines[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(host.textContent).toBe('');
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
