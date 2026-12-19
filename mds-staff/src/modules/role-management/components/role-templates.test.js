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
    await act(async () => container.querySelector('button[aria-label="Patient Records"]').click());
    expect(container.querySelector('[aria-label="Patient Search"]')).toBeNull();
    await act(async () => container.querySelector('button[aria-label="Personal Records"]').click());
    await act(async () => container.querySelector('[role="switch"][aria-label="View profiles and history"]').click());
    await act(async () => button('Save Template').click());

    expect(container.querySelector('[role="alert"]').textContent).toContain('Permission save failed.');
    expect(button('Save Template').disabled).toBe(false);
    expect(axiosRequest.post.mock.lastCall[1].variables.input.permissions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'profile_allow_view', enabled: true }),
        expect.objectContaining({ key: 'document_allow_view', enabled: true, branch: 'Manila' }),
      ]),
    );
  } finally {
    log.mockRestore();
  }
});

test('bulk editing updates linked permissions across groups and leaves protected access alone', async () => {
  axiosRequest.post.mockReset();
  axiosRequest.post.mockResolvedValueOnce({
    data: { data: { listPermissionTemplates: { templates: [template] } } },
  });
  await act(async () => root.render(<RoleTemplates />));
  const bulk = label => container.querySelector(`[aria-label="All permissions in ${label}"]`);
  expect(bulk('Documents').disabled).toBe(true);
  await act(async () => button(template.label).click());
  await act(async () => bulk('Documents').click());
  expect(bulk('Documents').getAttribute('aria-checked')).toBe('true');
  expect(bulk('Health Chat').dataset.state).toBe('partial');
  expect(container.querySelector('[role="status"]').textContent).toContain('Reply, extend and close assigned chats');
  expect(container.querySelector('[title="Grant elevated permission"]')).not.toBeNull();
  await act(async () => bulk('Health Chat').click());
  expect(bulk('Health Chat').getAttribute('aria-checked')).toBe('true');
  await act(async () => bulk('Health Chat').click());
  expect(bulk('Documents').dataset.state).toBe('partial');
  expect(container.querySelector('[role="status"]').textContent).toContain('Share issued documents in chat');
});

test('opening an Inventory submodule closes the other without changing grants', async () => {
  await act(async () => root.render(<RoleTemplates />));
  const inventory = container.querySelector('button[aria-label="Inventory"][aria-expanded]');
  await act(async () => inventory.click());
  const groupPanel = document.getElementById(inventory.getAttribute('aria-controls'));
  const stock = groupPanel.querySelector('button[aria-label="Inventory"][aria-expanded]');
  const requests = groupPanel.querySelector('button[aria-label="Medicine Requests and Prescriptions"]');
  const panelFor = trigger => document.getElementById(trigger.getAttribute('aria-controls'));
  await act(async () => stock.click());
  expect(stock.getAttribute('aria-expanded')).toBe('true');
  expect(panelFor(stock).hasAttribute('inert')).toBe(false);
  await act(async () => requests.click());
  expect(stock.getAttribute('aria-expanded')).toBe('false');
  expect(panelFor(stock).hasAttribute('inert')).toBe(true);
  expect(requests.getAttribute('aria-expanded')).toBe('true');
  expect(panelFor(requests).querySelector('[aria-label="View requests"]').getAttribute('aria-checked')).toBe('true');
  expect(axiosRequest.post).toHaveBeenCalledTimes(1);
});
