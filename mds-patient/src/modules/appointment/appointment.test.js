import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import PatientAppointment from './appointment';
import { getAppointmentStatus, getScheduleAvailability, listOpenAppointments } from './patient-appointment-service';

jest.mock('../notification/notification-context', () => {
  const subscribe = () => () => {};
  return { usePatientNotifications: () => ({ subscribe }) };
});
jest.mock('../../context/settings-context', () => ({ getPatientSettings: () => ({}) }));
jest.mock('./patient-appointment-service', () => ({
  STATUS: {},
  ACTIVE_STATUSES: ['Pending', 'Scheduled', 'InProgress'],
  getAppointmentStatus: jest.fn(),
  listOpenAppointments: jest.fn(),
  countOpenAppointments: jest.fn().mockResolvedValue(1),
  getScheduleAvailability: jest.fn(),
}));
jest.mock('./components/SchedulerPicker', () => ({ schedulers, onSelect }) => (
  <button onClick={() => onSelect(schedulers[0])}>Choose scheduler</button>
));
jest.mock('./components/DateSessionPicker', () => ({ onDateChange, selectedDate, availability }) => (
  <>
    <button onClick={() => onDateChange('2026-12-04')}>Choose first date</button>
    <button onClick={() => onDateChange('2026-12-05')}>Choose second date</button>
    <div>{selectedDate} availability {availability?.morningAllowed}</div>
  </>
));

test('keeps the current date availability when an earlier request finishes later', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const oldAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let resolveFirst;
  const firstRequest = new Promise(resolve => { resolveFirst = resolve; });
  getAppointmentStatus.mockResolvedValue(null);
  listOpenAppointments.mockResolvedValue([{ id: 'scheduler' }]);
  getScheduleAvailability.mockReturnValueOnce(firstRequest).mockResolvedValueOnce({ morningAllowed: 5 });
  const click = label => [...container.querySelectorAll('button')].find(button => button.textContent === label).click();

  try {
    await act(async () => root.render(<PatientAppointment />));
    await act(async () => click('Choose scheduler'));
    await act(async () => click('Choose first date'));
    await act(async () => click('Choose second date'));
    await act(async () => resolveFirst({ morningAllowed: 0 }));
    expect(container.textContent).toContain('2026-12-05 availability 5');
  } finally {
    await act(async () => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});
