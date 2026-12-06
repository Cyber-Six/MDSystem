import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../packages-core-adapter.js', () => ({ axiosRequest: { post: jest.fn() }, TokenStorage: {} }));
jest.mock('../../../../../mds-staff/src/packages-core-adapter.js', () => ({ axiosRequest: { post: jest.fn() }, TokenStorage: {} }));

const coreReact = require('node:module').createRequire(require.resolve('@mdsystem/core/web/resend-cooldown')).resolve('react');
if (coreReact !== require.resolve('react')) jest.doMock(coreReact, () => require('react'));
const PatientLogin = require('../login.jsx').default;
const PatientRegister = require('../register.jsx').default;
const staffDirectory = require('node:path').dirname(require.resolve('../../../../../mds-staff/package.json'));
const staffReact = require('node:module').createRequire(staffDirectory + '/package.json').resolve('react');
if (staffReact !== require.resolve('react')) jest.doMock(staffReact, () => require('react'));
const StaffLogin = require('../../../../../mds-staff/src/modules/auth/login.jsx').default;
const patientRequest = require('../../../packages-core-adapter.js').axiosRequest;
const staffRequest = require('../../../../../mds-staff/src/packages-core-adapter.js').axiosRequest;

test.each([['patient', PatientLogin, patientRequest], ['staff', StaffLogin, staffRequest]])('%s email login disables resend until cooldown and synchronizes a rejected request', async (_, Login, request) => {
  jest.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  request.post.mockReset().mockResolvedValueOnce({ data: { ok: true, LoginKey: 'fixture' } })
    .mockResolvedValueOnce({ data: { ok: true, retryAfterSeconds: 29 } })
    .mockRejectedValueOnce({ response: { data: { error: 'EMAIL_COOLDOWN_ACTIVE', retryAfterSeconds: 12 } } });
  const type = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  try {
    await act(async () => root.render(<Login />));
    await act(async () => { type(host.querySelector('input[type="email"]'), 'fixture@tip.edu.ph'); type(host.querySelector('input[type="password"]'), 'fixture-password'); });
    await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    let button = [...host.querySelectorAll('button')].find(item => item.textContent.includes('Resend'));
    expect(button.textContent).toContain('30s'); expect(button.disabled).toBe(true);
    expect(host.querySelector('input[aria-label="Verification code digit 1 of 6"]').className).not.toContain('dark:bg-neutral-900');
    await act(async () => jest.advanceTimersByTime(30000));
    button = [...host.querySelectorAll('button')].find(item => item.textContent.includes('Resend'));
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    button = [...host.querySelectorAll('button')].find(item => item.textContent.includes('Resend'));
    expect(button.disabled).toBe(true); expect(button.textContent).toContain('12s');
    expect(request.post).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount()); host.remove(); jest.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('registration waits 30 seconds after sending a verification code', async () => {
  jest.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  patientRequest.post.mockReset().mockResolvedValueOnce({ data: { ok: true } })
    .mockResolvedValueOnce({ data: { ok: true, retryAfterSeconds: 29 } });
  const type = (name, value) => {
    const input = host.querySelector(`input[name="${name}"]`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  try {
    await act(async () => root.render(<PatientRegister onBackToLogin={jest.fn()} />));
    await act(async () => { type('email', 'fixture@tip.edu.ph'); type('password', 'fixture-password'); type('confirmPassword', 'fixture-password'); });
    await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const button = [...host.querySelectorAll('button')].find(item => item.textContent.includes('Resend'));
    expect(button.textContent).toContain('30s'); expect(button.disabled).toBe(true);
    await act(async () => jest.advanceTimersByTime(30000));
    expect(button.disabled).toBe(false);
    expect(patientRequest.post).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount()); host.remove(); jest.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
