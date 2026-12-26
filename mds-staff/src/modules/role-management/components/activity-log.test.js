import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActivityLog from './activity-log';
import { fetchSystemAuditLog } from '../staff-service';

jest.mock('../staff-service', () => ({ fetchSystemAuditLog: jest.fn() }));

test('date filters request activity for the selected period', async () => {
  fetchSystemAuditLog.mockResolvedValue({ entries: [], totalCount: 0 });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ActivityLog staffId="test-staff" />));
    const [from, to] = container.querySelectorAll('input[type="date"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setValue.call(from, '2026-01-06');
      from.dispatchEvent(new Event('input', { bubbles: true }));
      from.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      setValue.call(to, '2026-01-07');
      to.dispatchEvent(new Event('input', { bubbles: true }));
      to.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(fetchSystemAuditLog).toHaveBeenLastCalledWith('test-staff', expect.objectContaining({
      dateFrom: '2026-01-06', dateTo: '2026-01-07',
    }));
  } finally {
    act(() => root.unmount());
  }
});
