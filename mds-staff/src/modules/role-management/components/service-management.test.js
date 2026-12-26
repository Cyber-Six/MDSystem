import { ActionContext } from '../../../context/action-gate';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ServiceManagement from './service-management';
import { axiosRequest } from '../../../packages-core-adapter';

jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { get: jest.fn() } }));

let root;
let container;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  jest.clearAllMocks();
});

test('shows descriptions and record counts in pages', async () => {
  const labels = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, label: `Label ${i + 1}`, description: `Description ${i + 1}`, recordCount: i }));
  axiosRequest.get.mockResolvedValue({ data: { success: true, labelDetailsVersion: 1, labels } });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><ServiceManagement /></ActionContext.Provider>));
  expect(container.textContent).toContain('Description 1');
  expect(container.querySelector('li').textContent).toContain('0 records');
  expect(container.textContent).not.toContain('Description 11');
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Next').click());
  expect(container.textContent).toContain('Description 11');
  expect(container.textContent).toContain('Page 2 of 2');
});

test('blocks creation when the staff server cannot return title details', async () => {
  axiosRequest.get.mockResolvedValue({ data: { success: true, labels: [] } });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><ServiceManagement /></ActionContext.Provider>));
  expect(container.querySelector('[role="alert"]').textContent).toContain('Update and restart the staff server');
  expect(container.querySelector('button[type="submit"]').disabled).toBe(true);
});

test('only prompts for a description after starting a new title and protects linked titles', async () => {
  document.body.appendChild(container);
  axiosRequest.get.mockResolvedValue({ data: { success: true, labelDetailsVersion: 1, labels: [
    { id: 1, label: 'Test report', description: 'Example', recordCount: 1 },
  ] } });
  await act(async () => root.render(<ActionContext.Provider value={() => true}><ServiceManagement /></ActionContext.Provider>));
  const input = container.querySelector('#service-label');
  const type = value => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(container.querySelector('textarea')).toBeNull();
  await type('Test');
  expect(container.querySelector('textarea')).toBeNull();
  await act(async () => container.querySelector('form button').click());
  expect(container.querySelector('#service-description')).toBeTruthy();
  await type(' TEST  report ');
  expect(container.querySelector('#service-description')).toBeNull();
  expect(container.querySelector('form button').disabled).toBe(true);
  const row = container.querySelector('li');
  expect(row.textContent).not.toContain('Delete');
  await act(async () => row.querySelector('button').click());
  expect(row.textContent).toContain('Close');
  expect([...row.querySelectorAll('button')].find(b => b.textContent === 'Delete').disabled).toBe(true);
  await act(async () => row.querySelector('button').click());
  expect(row.querySelector('form')).toBeNull();
  container.remove();
});
