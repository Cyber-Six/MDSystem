import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  InventoryHistoryProvider, useReleaseHistory, clearLegacyPatientHistory, readStockTransactions, saveStockTransactions,
} from './inventory-history-context.jsx';
import { axiosRequest } from '../../packages-core-adapter';
import { setMedicineRequestStatus } from './medicine-request-service.jsx';

jest.mock('../../packages-core-adapter', () => ({ axiosRequest: { post: jest.fn() } }));

const key = 'mds_inventory_transactions';
const patientNote = 'Synthetic private note';

beforeEach(() => localStorage.clear());

test('removes old patient-bearing history and retains only stock movements on future saves', () => {
  const stock = { id: 1, action: 'add', quantity: 5 };
  const release = { id: 2, action: 'direct_release', patientId: 123, notes: patientNote };
  const issue = { id: 3, action: 'issue', notes: patientNote };
  localStorage.setItem('mds_direct_release_history', JSON.stringify([release]));
  localStorage.setItem(key, JSON.stringify([stock, release, issue]));
  clearLegacyPatientHistory();
  expect(localStorage.getItem('mds_direct_release_history')).toBeNull();
  expect(JSON.parse(localStorage.getItem(key))).toEqual([stock]);
  saveStockTransactions([issue, release, stock]);
  expect(JSON.parse(localStorage.getItem(key))).toEqual([stock]);
  localStorage.setItem(key, 'invalid');
  clearLegacyPatientHistory();
  expect(readStockTransactions()).toEqual([]);
  expect(localStorage.getItem(key)).toBeNull();
});

test('release history survives route changes within a session and clears on logout or account switch', () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  let record;
  function Consumer() {
    const [history, setHistory] = useReleaseHistory();
    record = () => setHistory([patientNote]);
    return history.join('');
  }
  const render = visible => act(() => root.render(
    React.createElement(InventoryHistoryProvider, null, visible && React.createElement(Consumer))
  ));
  const changeToken = (oldValue, newValue) => act(() => window.dispatchEvent(
    new StorageEvent('storage', { key: 'staff_refreshToken', oldValue, newValue })
  ));
  try {
    render(true);
    act(record);
    render(false);
    render(true);
    changeToken('a:device:first', 'a:device:second');
    expect(container.textContent).toBe(patientNote);
    const staleCompletion = record;
    changeToken('a:device:second', 'b:device:third');
    act(staleCompletion);
    expect(container.textContent).toBe('');
    act(record);
    act(() => window.dispatchEvent(new CustomEvent('mds:auth-changed')));
    expect(container.textContent).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  } finally {
    act(() => root.unmount());
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('status updates deliver notes and surface failure without printing request or response details', async () => {
  const logs = ['log', 'error', 'warn'].map(method => jest.spyOn(console, method).mockImplementation(() => {}));
  try {
    const record = { id: 123, notes: patientNote };
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { setStatusMedicineRequest: record } } });
    await expect(setMedicineRequestStatus(123, 'Approved', patientNote)).resolves.toEqual(record);
    expect(axiosRequest.post.mock.calls[0][1].variables.notes).toBe(patientNote);
    axiosRequest.post.mockResolvedValueOnce({ data: { errors: [{ message: patientNote }] } });
    await expect(setMedicineRequestStatus(123, 'Approved', patientNote)).rejects.toThrow(patientNote);
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(patientNote);
  } finally {
    logs.forEach(log => log.mockRestore());
  }
});
