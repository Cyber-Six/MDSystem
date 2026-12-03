import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AppointmentQueue from './appointment-queue';
import { listAllSchedulers, loadInitialQueueData, searchByStatus } from '../staff-appointment-service';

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
    await act(async () => onIntersect([{ isIntersecting: true }]));
    expect(searchByStatus).toHaveBeenCalledWith('Pending', 15, 15, expect.any(Object));
    const tab = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Scheduled');
    await act(async () => tab.click());
    await act(async () => finishOldPage([{ id: 31, patientName: 'Stale fixture' }]));
    expect(container.textContent).toContain('Scheduled fixture');
    expect(container.textContent).not.toContain('Stale fixture');
  } finally {
    await act(async () => root.unmount());
    global.IntersectionObserver = oldObserver;
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});
