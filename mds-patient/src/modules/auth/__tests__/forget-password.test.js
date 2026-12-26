import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('../../../packages-core-adapter.js', () => ({ axiosRequest: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../../../../../mds-staff/src/packages-core-adapter.js', () => ({ axiosRequest: { get: jest.fn(), post: jest.fn() } }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../data-consent', () => () => null);

const PatientReset = require('../forget-password.jsx').default;
const Register = require('../register.jsx').default;
const staffDirectory = require('node:path').dirname(require.resolve('../../../../../mds-staff/package.json'));
const staffReact = require('node:module').createRequire(staffDirectory + '/package.json').resolve('react');
if (staffReact !== require.resolve('react')) jest.doMock(staffReact, () => require('react'));
const StaffReset = require('../../../../../mds-staff/src/modules/auth/forget-password.jsx').default;
const patientRequest = require('../../../packages-core-adapter.js').axiosRequest;
const staffRequest = require('../../../../../mds-staff/src/packages-core-adapter.js').axiosRequest;

test.each([
  ['patient registration', Register, patientRequest],
  ['patient password reset', PatientReset, patientRequest],
  ['staff password reset', StaffReset, staffRequest],
])('%s renders the runtime challenge without a build key', async (_, Form, request) => {
  request.get.mockResolvedValueOnce({ data: { required: true, siteKey: 'synthetic-runtime-key' } });
  const previousCaptcha = window.grecaptcha;
  window.grecaptcha = { render: jest.fn(() => 1) };
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Form />));
    expect(request.get).toHaveBeenCalledWith('/auth/captcha/status', expect.objectContaining({ signal: expect.anything() }));
    expect(window.grecaptcha.render).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ sitekey: 'synthetic-runtime-key' }));
  } finally {
    act(() => root.unmount());
    window.grecaptcha = previousCaptcha;
  }
});
test.each([
  ['patient', PatientReset, patientRequest],
  ['staff', StaffReset, staffRequest],
])('%s submits a reset request and can resend after a cooldown', async (_, ResetForm, request) => {
  jest.useFakeTimers();
  request.post.mockReset().mockResolvedValueOnce({ data: { retryAfterSeconds: 30 } }).mockRejectedValueOnce({
    response: { data: { error: 'EMAIL_COOLDOWN_ACTIVE', retryAfterSeconds: 20, message: 'Try again in 20 seconds.' } },
  }).mockResolvedValueOnce({});
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const submit = () => act(async () => host.querySelector('form').dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true }),
  ));

  try {
    await act(async () => root.render(<ResetForm onBackToLogin={jest.fn()} />));
    const input = host.querySelector('input[type="email"]');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setValue.call(input, 'fixture@tip.edu.ph');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit();
    expect(input.value).toBe('fixture@tip.edu.ph');
    const button = host.querySelector('button[type="submit"]');
    expect(button.textContent).toContain('Resend in 30s');
    expect(button.disabled).toBe(true);
    await submit();
    expect(request.post).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(30000));
    expect(button.textContent).toContain('Resend reset link');
    expect(button.disabled).toBe(false);
    await submit();
    expect(host.textContent).toContain('Try again in 20 seconds.');
    expect(button.disabled).toBe(true);
    await act(async () => jest.advanceTimersByTime(20000));
    await submit();
    expect(request.post).toHaveBeenCalledTimes(3);
    for (const args of request.post.mock.calls) {
      expect(args).toEqual(['/auth/password/forget-password', { email: 'fixture@tip.edu.ph', recaptchaToken: '' }]);
    }
  } finally {
    act(() => root.unmount());
    host.remove();
    jest.useRealTimers();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
