import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ActionContext } from '../../../context/action-gate';
import * as service from '../staff-appointment-service';
import AvailabilityManager from './availability-manager';

jest.mock('../../../hooks/use-staff-profile', () => ({
  useStaffProfile: () => ({ profile: { branch: 'Manila' } }),
}));
jest.mock('./whitelist-manager', () => () => null);
jest.mock('../staff-appointment-service', () => ({
  listAllSchedulers: jest.fn(),
  listAllRequirements: jest.fn(),
  listWhitelist: jest.fn(),
  listCustomDates: jest.fn(),
  getMonthAvailability: jest.fn(),
  checkDateOccupancy: jest.fn(),
  setCustomDates: jest.fn(),
  unsetCustomDates: jest.fn(),
  createScheduler: jest.fn(),
  cancelDateAppointments: jest.fn(),
}));

const scheduler = {
  id: '1', label: 'Clinic', location: 'Arlegui', schedulePerWeek: ['Monday'],
  morningAllowed: 20, afternoonAllowed: 15, isActive: true, containsCustomDates: false,
};

let container;
let root;
let previousActEnvironment;
const button = label => [...container.querySelectorAll('button')].find(item => item.textContent.trim() === label);
const dateButton = label => container.querySelector(`button[aria-label^="${label}"]`);
const render = () => act(async () => {
  root.render(<ActionContext.Provider value={() => true}><AvailabilityManager /></ActionContext.Provider>);
});
const doubleClick = target => act(async () => {
  for (const [type, detail] of [['click', 1], ['click', 2], ['dblclick', 2]]) {
    target.dispatchEvent(new MouseEvent(type, { detail, bubbles: true }));
  }
  jest.advanceTimersByTime(350);
});

beforeEach(() => {
  previousActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers({ now: new Date(2099, 0, 1, 12) });
  jest.resetAllMocks();
  service.listAllSchedulers.mockResolvedValue([scheduler]);
  service.listAllRequirements.mockResolvedValue([]);
  service.listWhitelist.mockResolvedValue([]);
  service.listCustomDates.mockResolvedValue([]);
  service.getMonthAvailability.mockResolvedValue([]);
  service.checkDateOccupancy.mockResolvedValue({ count: 0 });
  service.setCustomDates.mockImplementation(async (_id, entries) => entries);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.useRealTimers();
  global.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

test('double-click opens an off-day using the scheduler capacities without opening the date editor', async () => {
  await render();
  await doubleClick(dateButton('Tue, Jan 6'));
  expect(dateButton('Tue, Jan 6').getAttribute('aria-label')).toContain('Custom');
  expect(service.setCustomDates).not.toHaveBeenCalled();
  await act(async () => button('Save changes').click());
  expect(service.setCustomDates).toHaveBeenCalledWith('1', [{
    scheduledDate: '2099-01-06', type: 'Include', morningAllowed: 20, afternoonAllowed: 15,
  }]);
  expect(container.querySelector('[aria-label="Edit date"]')).toBeNull();
});

test('a booked date asks for confirmation before setting the disable flag and keeps bookings', async () => {
  service.checkDateOccupancy.mockResolvedValue({ count: 2 });
  await render();
  await doubleClick(dateButton('Mon, Jan 5'));
  expect(service.checkDateOccupancy).not.toHaveBeenCalled();
  await act(async () => button('Save changes').click());
  expect(container.textContent).toContain('This date has 2 active appointments.');
  expect(service.setCustomDates).not.toHaveBeenCalled();
  await act(async () => button('Cancel (do nothing)').click());
  expect(service.setCustomDates).not.toHaveBeenCalled();

  await act(async () => button('Save changes').click());
  const keep = [...container.querySelectorAll('button')].find(item => item.textContent.includes('Keep existing appointments'));
  await act(async () => keep.click());
  expect(service.setCustomDates).toHaveBeenCalledWith('1', [{
    scheduledDate: '2099-01-05', type: 'Exclude', morningAllowed: 20, afternoonAllowed: 15,
  }]);
  expect(service.cancelDateAppointments).not.toHaveBeenCalled();
});

test('a draft previews both date changes and submits them together with scheduler creation', async () => {
  await render();
  await act(async () => button('New scheduler').click());
  await doubleClick(dateButton('Mon, Jan 5'));
  await doubleClick(dateButton('Sun, Jan 4'));
  expect(dateButton('Mon, Jan 5').getAttribute('aria-label')).toContain('Disabled');
  expect(dateButton('Sun, Jan 4').getAttribute('aria-label')).toContain('Custom');
  expect(service.setCustomDates).not.toHaveBeenCalled();
  expect(service.checkDateOccupancy).not.toHaveBeenCalled();

  const capacity = container.querySelector('#scheduler-morningAllowed');
  for (const invalid of ['12abc', '1.5', '-1', '2147483648']) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(capacity, invalid);
      capacity.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(capacity.value).toBe('25');
  }
  const name = container.querySelector('input[placeholder="e.g., General Consultation"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(name, 'New Clinic');
    name.dispatchEvent(new Event('input', { bubbles: true }));
  });
  service.createScheduler.mockResolvedValue({ id: '2' });
  await act(async () => button('Create').click());
  expect(service.createScheduler).toHaveBeenCalledWith(expect.objectContaining({
    label: 'New Clinic', morningAllowed: 25,
    customDates: [
      { scheduledDate: '2099-01-05', type: 'Exclude', morningAllowed: 25, afternoonAllowed: 25 },
      { scheduledDate: '2099-01-04', type: 'Include', morningAllowed: 25, afternoonAllowed: 25 },
    ],
  }));
});

test.each([
  ['Mon, Jan 5', '2099-01-05', 'Exclude', 'Open'],
  ['Tue, Jan 6', '2099-01-06', 'Include', ''],
  ['Tue, Jan 6', '2099-01-06', 'Exclude', ''],
])('double-click removes the custom override for %s and restores weekly availability', async (label, scheduledDate, type, status) => {
  service.listCustomDates.mockResolvedValueOnce([{ scheduledDate, type, morningAllowed: 20, afternoonAllowed: 15 }]);
  await render();
  await doubleClick(dateButton(label));
  expect(service.unsetCustomDates).not.toHaveBeenCalled();
  expect(dateButton(label).getAttribute('aria-label')).toBe(`${label}, 2099${status ? `, ${status}` : ''}`);
  await act(async () => button('Save changes').click());
  expect(service.unsetCustomDates).toHaveBeenCalledWith('1', [scheduledDate]);
  expect(service.setCustomDates).not.toHaveBeenCalled();
});

test('a legacy disabled recurring date previews its weekly slot limits on double-click', async () => {
  service.getMonthAvailability.mockResolvedValue([{ scheduledDate: '2099-01-05', morningAllowed: 0, afternoonAllowed: 0 }]);
  await render();
  expect(dateButton('Mon, Jan 5').getAttribute('aria-label')).toContain('Disabled');
  await doubleClick(dateButton('Mon, Jan 5'));
  expect(dateButton('Mon, Jan 5').getAttribute('aria-label')).toContain('Open');
  expect(service.setCustomDates).not.toHaveBeenCalled();
});

test('Cancel discards a calendar preview and a failed save keeps it available for retry', async () => {
  jest.spyOn(console, 'error').mockImplementationOnce(() => {});
  service.setCustomDates.mockRejectedValueOnce(new Error('Date update failed'));
  await render();
  const label = 'Tue, Jan 6';
  const original = dateButton(label).getAttribute('aria-label');
  await doubleClick(dateButton(label));
  await act(async () => button('Save changes').click());
  expect(container.textContent).toContain('Date update failed');
  expect(dateButton(label).getAttribute('aria-label')).toContain('Custom');
  expect(button('Save changes').disabled).toBe(false);
  await act(async () => button('Cancel').click());
  expect(dateButton(label).getAttribute('aria-label')).toBe(original);
  expect(button('Save changes').disabled).toBe(true);
  console.error.mockRestore();
});

test('double-click undoes both date overrides in a new scheduler draft', async () => {
  await render();
  await act(async () => button('New scheduler').click());
  for (const label of ['Mon, Jan 5', 'Sun, Jan 4']) {
    const original = dateButton(label).getAttribute('aria-label');
    await doubleClick(dateButton(label));
    expect(dateButton(label).getAttribute('aria-label')).not.toBe(original);
    await doubleClick(dateButton(label));
    expect(dateButton(label).getAttribute('aria-label')).toBe(original);
  }
  expect(service.unsetCustomDates).not.toHaveBeenCalled();
});
