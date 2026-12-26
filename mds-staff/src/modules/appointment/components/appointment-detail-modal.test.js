import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AppointmentDetailModal from './appointment-detail-modal';

jest.mock('../staff-appointment-service', () => ({}));

test('visit actions follow the Manila day while cancellation remains available', async () => {
  const previous = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers().setSystemTime(new Date('2026-01-01T16:01:00Z'));
  const container = document.createElement('div');
  const root = createRoot(container);
  const onClose = jest.fn();
  const onMarkDone = jest.fn();
  const onMarkComplete = jest.fn();
  const render = (status, scheduledDate) => act(async () => {
    root.render(<AppointmentDetailModal hideHistory onClose={onClose} onMarkDone={onMarkDone}
      onMarkComplete={onMarkComplete} onQueue={jest.fn()} onCancel={jest.fn()} onConfirm={jest.fn()}
      appointment={{ id: '1', patientId: '2', status, scheduledDate, session: 'Afternoon',
        arrived_at: status === 'InProgress' ? '2026-01-02 00:01:00' : null }} />);
  });
  const button = label => [...container.querySelectorAll('button')].find(b => b.textContent.trim() === label);
  try {
    await render('Pending', '2026-01-03');
    expect(button('Reject')).toBeDefined();
    expect(button('Cancel appointment').disabled).toBe(false);
    await render('Scheduled', '2026-01-03');
    expect(button('Check In').disabled).toBe(true);
    expect(button('Cancel appointment').disabled).toBe(false);
    await render('Scheduled', '2026-01-02');
    await act(async () => button('Check In').click());
    expect(onMarkDone).toHaveBeenCalledWith('1');
    expect(onClose).not.toHaveBeenCalled();
    await render('InProgress', '2026-01-02');
    expect(button('Add to clinic queue').disabled).toBe(false);
    expect(button('Complete Visit').disabled).toBe(false);
    await render('InProgress', '2026-01-01');
    expect(button('Complete Visit').disabled).toBe(true);
    expect(button('Add to clinic queue').disabled).toBe(true);
    const reason = container.querySelector('input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(reason, 'Checkout was missed');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button('Complete Visit').disabled).toBe(false);
    await act(async () => button('Complete Visit').click());
    expect(onMarkComplete).toHaveBeenCalledWith('2', '1', 'Checkout was missed');
    expect(button('Cancel appointment').disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    jest.useRealTimers();
    global.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
