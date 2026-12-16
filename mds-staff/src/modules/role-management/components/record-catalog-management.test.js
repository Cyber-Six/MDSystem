import { ActionContext } from '../../../context/action-gate';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RecordCatalogManagement from './record-catalog-management';
import { axiosRequest } from '../../../packages-core-adapter';

jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { get: jest.fn() } }));

test('detects an HTML fallback and loads programs after retry', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  axiosRequest.get.mockResolvedValueOnce({ data: '<html>Not found</html>' })
    .mockResolvedValueOnce({ data: { success: true, items: [{ id: 1, name: 'Computer Engineering' }] } });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><RecordCatalogManagement catalogType="programs" /></ActionContext.Provider>));
  expect(container.querySelector('[role="alert"]').textContent).toContain('staff API');
  expect(container.textContent).not.toContain('0 programs');
  expect(container.querySelector('button[type="submit"], form button').disabled).toBe(true);
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Retry loading').click());
  expect(container.textContent).toContain('Computer Engineering');
  expect(axiosRequest.get).toHaveBeenLastCalledWith('/documents/service-catalogs/programs');
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test('defaults to unvalidated entries and allows searching all entries', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  axiosRequest.get.mockResolvedValue({ data: { success: true, items: [
    { id: 1, name: 'Pending allergen', active: false },
    { id: 2, name: 'Validated allergen', active: true },
  ] } });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><RecordCatalogManagement /></ActionContext.Provider>));
  expect(container.textContent).toContain('Pending allergen');
  expect(container.textContent).not.toContain('Validated allergen');
  const filter = container.querySelector('#catalog-validity');
  await act(async () => { filter.value = 'all'; filter.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(container.textContent).toContain('Validated allergen');
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});
