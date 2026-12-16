import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { axiosRequest } from '../../../packages-core-adapter';
import RoleTemplates from './role-templates';

jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { post: jest.fn() } }));

const template = { id: '81', label: 'Clinic Support', permissions: [] };
let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  container.tabIndex = -1;
  document.body.appendChild(container);
  root = createRoot(container);
  axiosRequest.post.mockResolvedValueOnce({
    data: { data: { listPermissionTemplates: { templates: [] } } },
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  jest.resetAllMocks();
});

function button(label) {
  return [...container.querySelectorAll('button')].find(item => item.textContent.trim() === label);
}

function type(input, value) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setValue.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

test('shows a create rejection, keeps the role name, and applies only the successful retry', async () => {
  axiosRequest.post.mockResolvedValueOnce({
    data: { data: { createPermissionTemplate: { ok: false, message: 'Role creation failed.' } } },
  });
  await act(async () => root.render(<RoleTemplates />));
  await act(async () => button('Add Role').click());
  const name = container.querySelector('#new-role-name');
  await act(async () => type(name, template.label));
  await act(async () => button('Add').click());

  expect(container.querySelector('[role="alert"]').textContent).toContain('Role creation failed.');
  expect(name.value).toBe(template.label);
  expect(button(template.label)).toBeUndefined();

  let finishCreate;
  axiosRequest.post.mockReturnValueOnce(new Promise(resolve => { finishCreate = resolve; }));
  await act(async () => button('Add').click());
  expect(button('Adding…').disabled).toBe(true);
  await act(async () => finishCreate({ data: { data: { createPermissionTemplate: { ok: true, template } } } }));

  expect(container.querySelector('#new-role-name')).toBeNull();
  expect(button(template.label)).toBeDefined();
  expect(axiosRequest.post).toHaveBeenCalledTimes(3);
});

test('preserves campus scope while keeping permission edits available for retry', async () => {
  axiosRequest.post.mockReset();
  axiosRequest.post.mockResolvedValueOnce({
    data: { data: { listPermissionTemplates: { templates: [{ ...template, permissions: [{ key: 'document_allow_view', enabled: true, branch: 'Manila' }] }] } } },
  });
  axiosRequest.post.mockResolvedValueOnce({
    data: { data: { updatePermissionTemplate: { ok: false, message: 'Permission save failed.' } } },
  });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await act(async () => root.render(<RoleTemplates />));
    await act(async () => button(template.label).click());
    await act(async () => container.querySelector('button[aria-label="Patient Search"]').click());
    await act(async () => [...container.querySelectorAll('label')].find(label =>
      label.textContent.includes('Find patients')).querySelector('input').click());
    await act(async () => button('Save Template').click());

    expect(container.querySelector('[role="alert"]').textContent).toContain('Permission save failed.');
    expect(button('Save Template').disabled).toBe(false);
    expect(axiosRequest.post.mock.lastCall[1].variables.input.permissions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'patient_allow_search', enabled: true }),
        expect.objectContaining({ key: 'document_allow_view', enabled: true, branch: 'Manila' }),
      ]),
    );
  } finally {
    log.mockRestore();
  }
});
