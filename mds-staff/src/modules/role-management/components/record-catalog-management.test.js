import { ActionContext } from '../../../context/action-gate';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RecordCatalogManagement from './record-catalog-management';
import { axiosRequest } from '../../../packages-core-adapter';

jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { get: jest.fn(), patch: jest.fn(), post: jest.fn() } }));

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

test('routes overlapping IDs to their own catalog and disables transfers', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  axiosRequest.get.mockImplementation(async url => {
    const kind = url.split('/').pop();
    return { data: { success: true, items: [
      { id: 1, name: kind + ' pending', active: false },
      { id: 2, name: kind + ' destination', active: true },
    ] } };
  });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><RecordCatalogManagement /></ActionContext.Provider>));
  expect(container.querySelector('#record-catalog').value).toBe('all');
  expect(container.querySelector('#catalog-validity').value).toBe('invalid');
  expect(container.querySelectorAll('li')).toHaveLength(7);
  expect(container.textContent).not.toContain('appliances pending');
  const row = [...container.querySelectorAll('li')].find(li => li.textContent.includes('vaccines pending'));
  await act(async () => row.querySelector('button').click());
  expect(container.querySelectorAll('[aria-expanded=true]')).toHaveLength(1);
  expect(row.textContent).not.toContain('Transfer records');
  await act(async () => [...row.querySelectorAll('button')].find(b => b.textContent === 'Validate').click());
  expect(axiosRequest.patch).toHaveBeenCalledWith('/documents/service-catalogs/vaccines/1/status', { active: true });
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test('linked records only offer compatible validated variants and require confirmation', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  axiosRequest.get.mockImplementation(async url => ({ data: { success: true, items: url.endsWith('/operations') ? [
    { id: 1, name: 'Xray', active: false, recordCount: 12 },
    { id: 2, name: 'X-ray', active: true },
    { id: 3, name: 'Chest X-ray', active: true },
    { id: 4, name: 'X ray', active: false },
  ] : [] } }));
  try {
    await act(async () => root.render(<ActionContext.Provider value={() => true}><RecordCatalogManagement /></ActionContext.Provider>));
    const row = container.querySelector('li');
    await act(async () => row.querySelector('button').click());
    expect(row.textContent).not.toContain('Save name');
    expect(row.textContent).not.toContain('Delete');
    const select = row.querySelector('select');
    expect([...select.options].map(o => o.textContent)).toEqual(['Choose an entry','X-ray']);
    await act(async () => { select.value = '2'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    const click = name => act(async () => [...row.querySelectorAll('button')].find(b => b.textContent === name).click());
    await click('Submit for approval');
    expect(axiosRequest.post).not.toHaveBeenCalled();
    await click('Confirm');
    expect(axiosRequest.post).toHaveBeenCalledWith('/documents/service-catalogs/operations/reviews',
      expect.objectContaining({ action: 'propose', sourceId: 1, targetId: 2 }));
  } finally {
    act(() => root.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
