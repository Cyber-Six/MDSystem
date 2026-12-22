import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActivityLog from './activity-log';
import { fetchSystemAuditLog } from '../staff-service';

jest.mock('../staff-service', () => ({ fetchSystemAuditLog: jest.fn() }));

test('selecting an audit period drills into that period without shrinking the overview', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-01-07T14:00:00Z'));
  fetchSystemAuditLog.mockResolvedValue({
    entries: [],
    totalCount: 0,
    timeline: [{ start: '2026-01-06T00:00:00Z', count: 12, failedLogins: 0 }],
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ActivityLog staffId="test-staff" />));
    await act(async () => container.querySelector('[aria-label="6 Jan UTC, 12 events"]').click());
    expect(fetchSystemAuditLog).toHaveBeenLastCalledWith('test-staff', expect.objectContaining({
      dateFrom: '2026-01-06T00:00:00Z',
      dateTo: '2026-01-06T23:59:59.999Z',
      timelineFrom: '2026-01-01',
      timelineTo: '2026-01-08',
    }));
    expect(container.querySelector('[aria-label="6 Jan UTC, 12 events"]').getAttribute('aria-pressed')).toBe('true');
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});
