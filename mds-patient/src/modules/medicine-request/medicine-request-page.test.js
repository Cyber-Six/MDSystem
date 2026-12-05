import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MedicineRequestPage from './medicine-request-page';
import { sendGraphQLRequest } from '../../utils/graphql-client';
import { getMyPersonalEmail } from '../../services/emr-service';

jest.mock('../../services/emr-service', () => ({ getMyPersonalEmail: jest.fn() }));
jest.mock('../../utils/graphql-client', () => ({ sendGraphQLRequest: jest.fn() }));
jest.mock('../notification/notification-context', () => {
  const subscribe = () => () => {};
  return { usePatientNotifications: () => ({ subscribe }) };
});

test('switching pickup clinics clears the basket and ignores late stock from the previous clinic', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const oldAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let finishCasal;
  const delayedResponse = new Promise(resolve => { finishCasal = resolve; });
  const available = (id, name) => ({ getAvailableMedicine: [{ id, item_name: name, category: 'Medicine' }] });
  getMyPersonalEmail.mockResolvedValue('m-test@example.invalid');
  sendGraphQLRequest.mockImplementation(async (query, variables) => {
    if (variables.location === 'Casal') return delayedResponse;
    if (variables.location === 'Arlegui') return available(1, 'Arlegui medicine');
    if (query.includes('GetMedicineStatus')) return { getMedicineStatus: [] };
    return { getAvailableMedicine: [] };
  });
  const choose = name => act(async () => host.querySelector(`input[value="${name}"]`).click());

  try {
    await act(async () => root.render(<MedicineRequestPage />));
    await choose('Arlegui');
    await act(async () => host.querySelector('input[type="checkbox"]').click());
    expect(host.textContent).toContain('1/2 selected');
    await choose('Casal');
    expect(host.textContent).toContain('0/2 selected');
    expect(host.querySelector('button[type="submit"]').disabled).toBe(true);
    await choose('Arlegui');
    await act(async () => finishCasal(available(2, 'Casal medicine')));
    expect(host.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1);
    expect(host.textContent).toContain('Arlegui medicine');
    expect(host.textContent).not.toContain('Casal medicine');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});

test('patient history shows actual quantities after completion and preserves unknown legacy quantities', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const oldAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  getMyPersonalEmail.mockResolvedValue('q-test@example.invalid');
  sendGraphQLRequest.mockImplementation(async query => query.includes('GetMedicineStatus')
    ? { getMedicineStatus: [
      { id: '1', status: 'Completed', items: [{ medicineId: 3, itemName: 'Synthetic medicine', quantity: 1, dispensedQuantity: 3 }] },
      { id: '2', status: 'Completed', items: [{ medicineId: 4, itemName: 'Legacy medicine', quantity: 1 }] },
    ] }
    : { getAvailableMedicine: [] });
  try {
    await act(async () => root.render(<MedicineRequestPage />));
    expect(host.textContent).toContain('Synthetic medicine (3 dispensed)');
    expect(host.textContent).toContain('Legacy medicine (quantity unknown)');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    global.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});
