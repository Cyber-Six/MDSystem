import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AppointmentQueue from './appointment-queue';
import { getStatusCounts, listAllSchedulers, loadInitialQueueData, searchByStatus } from '../staff-appointment-service';

jest.mock('../../../hooks/use-staff-profile', () => ({ useStaffProfile: () => ({ profile: { branch: 'Manila' } }) }));
jest.mock('../staff-appointment-service', () => ({
  listAllSchedulers: jest.fn(),
  loadInitialQueueData: jest.fn(),
  searchByStatus: jest.fn(),
  getStatusCounts: jest.fn(),
}));

test('discard an old page that resolves after switching to a different queue tab', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const oldObserver = global.IntersectionObserver;
  const oldAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let onIntersect;
  global.IntersectionObserver = class {
    constructor(callback) { onIntersect = callback; }
    observe() {}
    disconnect() {}
  };
  let finishOldPage;
  const oldPage = new Promise(resolve => { finishOldPage = resolve; });
  listAllSchedulers.mockResolvedValue([]);
  getStatusCounts.mockResolvedValue({ Scheduled: 3, InProgress: 2 });
  loadInitialQueueData.mockResolvedValue({
    appointments: Array.from({ length: 15 }, (_, id) => ({ id, patientName: 'Pending fixture' })),
    counts: {},
  });
  searchByStatus.mockImplementation((status, offset) => {
    if (status === 'Pending' && offset === 15) return oldPage;
    return Promise.resolve([{ id: 30, patientName: 'Scheduled fixture' }]);
  });
  try {
    await act(async () => root.render(<AppointmentQueue />));
    expect(listAllSchedulers).not.toHaveBeenCalled();
    await act(async () => onIntersect([{ isIntersecting: true }]));
    expect(searchByStatus).toHaveBeenCalledWith('Pending', 15, 15, expect.any(Object));
    const tab = [...container.querySelectorAll('button')].find(button => button.textContent.startsWith('Scheduled'));
    await act(async () => tab.click());
    expect(searchByStatus).toHaveBeenLastCalledWith('Scheduled', 0, 15, expect.objectContaining({ additionalStatuses: [] }));
    await act(async () => finishOldPage([{ id: 31, patientName: 'Stale fixture' }]));
    expect(container.textContent).toContain('Scheduled fixture');
    expect(container.textContent).not.toContain('Stale fixture');
    await act(async () => tab.click());
    await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent.startsWith('Checked In')).click());
    expect(searchByStatus).toHaveBeenLastCalledWith('InProgress', 0, 15, expect.objectContaining({ additionalStatuses: [] }));
    await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent.startsWith('Closed')).click());
    expect(searchByStatus).toHaveBeenLastCalledWith('Completed', 0, 15, expect.objectContaining({
      additionalStatuses: ['NoShow', 'CancelledByPatient', 'CancelledByMedical', 'Rejected', 'Expired'],
    }));
    const filter = container.querySelector('[aria-label="Filter by status"]');
    await act(async () => {
      filter.value = 'NoShow';
      filter.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(searchByStatus).toHaveBeenLastCalledWith('NoShow', 0, 15, expect.objectContaining({ additionalStatuses: [] }));
  } finally {
    await act(async () => root.unmount());
    global.IntersectionObserver = oldObserver;
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});
