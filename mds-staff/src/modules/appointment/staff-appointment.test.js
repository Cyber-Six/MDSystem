import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ActionContext } from '../../context/action-gate';
import StaffAppointment from './staff-appointment';

const mockLocation = { key: 'test', state: {} };
jest.mock('react-router-dom', () => ({ useLocation: () => mockLocation }));
jest.mock('../notification/notification-context', () => ({ useStaffNotifications: () => ({ subscribe: jest.fn() }) }));
jest.mock('../../context/settings-context', () => ({}));
jest.mock('../../utils/persistent-view-state', () => ({
  readPersistedViewState: () => 'clinic', writePersistedViewState: jest.fn(),
}));
jest.mock('./staff-appointment-service', () => ({}));
jest.mock('./components/appointment-queue', () => () => 'Queue content');
jest.mock('./components/clinic-queue', () => () => 'Clinic content');
jest.mock('./components/patient-engagement', () => () => 'Engagement content');
jest.mock('./components/availability-manager', () => () => 'Schedule content');
jest.mock('./components/patient-lookup', () => () => 'Lookup content');
jest.mock('./components/appointment-detail-modal', () => () => null);

const records = 'appointment_allow_view_records';
const attendance = 'appointment_allow_attendance';
const schedule = 'appointment_allow_view_configuration';

test('navigation respects grants, saved clinic view, role changes and notification links', async () => {
  const previous = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = name => [...container.querySelectorAll('button')].find(b => b.textContent.trim() === name);
  const render = grants => act(async () => {
    const can = (key, branch) => Boolean(grants[key]) && (!branch || grants[key] === branch || grants[key] === 'Both');
    root.render(<ActionContext.Provider value={can}><StaffAppointment /></ActionContext.Provider>);
  });
  const all = { [records]: 'Both', [attendance]: 'Manila', [schedule]: 'Both' };
  try {
    await render(all);
    expect(button('Appointment Management').getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Clinic content');
    expect(button('Patient Lookup').closest('nav').getAttribute('aria-label')).toBe('Appointment Management');
    await act(async () => button('Patient Lookup').click());
    expect(button('Appointment Management').getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Lookup content');
    expect(container.textContent).toContain('appointment history');
    await act(async () => button('Patient Engagement').click());
    expect(container.textContent).toContain('Engagement content');
    await act(async () => button('Schedule Management').click());
    expect(button('Clinic Queue')).toBeUndefined();
    expect(button('Patient Lookup')).toBeUndefined();
    expect(container.textContent).toContain('Schedule content');
    mockLocation.key = 'notification';
    mockLocation.state = { section: 'queue' };
    await render(all);
    expect(container.textContent).toContain('Queue content');
    mockLocation.key = 'restricted';
    mockLocation.state = { section: 'clinic' };
    await render({ [records]: 'Manila', [attendance]: 'QuezonCity' });
    expect(button('Clinic Queue')).toBeUndefined();
    expect(button('Patient Engagement')).toBeUndefined();
    expect(button('Schedule Management')).toBeUndefined();
    expect(button('Patient Lookup')).toBeDefined();
    expect(container.textContent).toContain('Queue content');
    await render({ [schedule]: 'Manila' });
    expect(button('Appointment Management')).toBeUndefined();
    expect(button('Patient Lookup')).toBeUndefined();
    expect(container.textContent).toContain('Schedule content');
    await render({});
    expect(container.textContent).toContain('No appointment views');
  } finally {
    await act(async () => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
