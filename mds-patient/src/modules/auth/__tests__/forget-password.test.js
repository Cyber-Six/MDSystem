import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('../../../packages-core-adapter.js', () => ({ axiosRequest: { post: jest.fn() } }));
jest.mock('../../../../../mds-staff/src/packages-core-adapter.js', () => ({ axiosRequest: { post: jest.fn() } }));

const keyBeforeTest = process.env.VITE_RECAPTCHA_SITE_KEY;
process.env.VITE_RECAPTCHA_SITE_KEY = 'synthetic-key';
const PatientReset = require('../forget-password.jsx').default;
const staffDirectory = require('node:path').dirname(require.resolve('../../../../../mds-staff/package.json'));
const staffReact = require('node:module').createRequire(staffDirectory + '/package.json').resolve('react');
if (staffReact !== require.resolve('react')) jest.doMock(staffReact, () => require('react'));
const StaffReset = require('../../../../../mds-staff/src/modules/auth/forget-password.jsx').default;
const patientRequest = require('../../../packages-core-adapter.js').axiosRequest;
const staffRequest = require('../../../../../mds-staff/src/packages-core-adapter.js').axiosRequest;
if (keyBeforeTest === undefined) delete process.env.VITE_RECAPTCHA_SITE_KEY;
else process.env.VITE_RECAPTCHA_SITE_KEY = keyBeforeTest;

test.each([
  ['patient', PatientReset, patientRequest],
  ['staff', StaffReset, staffRequest],
])('%s reset and resend each require a new CAPTCHA token', async (_, ResetForm, request) => {
  request.post.mockReset().mockResolvedValueOnce({}).mockRejectedValueOnce({
    response: { data: { error: 'EMAIL_COOLDOWN_ACTIVE', message: 'Try again in 20 seconds.' } },
  }).mockResolvedValueOnce({});
  jest.useFakeTimers();
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const reset = jest.fn();
  let callbacks;
  window.grecaptcha = {
    ready: callback => callback(),
    render: (_container, options) => { callbacks = options; return 1; },
    reset,
  };
  const submit = () => act(async () => host.querySelector('form').dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true }),
  ));

  try {
    await act(async () => root.render(<ResetForm onBackToLogin={jest.fn()} />));
    await act(async () => jest.advanceTimersByTime(200));
    const input = host.querySelector('input[type="email"]');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setValue.call(input, 'fixture@tip.edu.ph');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      callbacks.callback('expired');
      callbacks['expired-callback']();
    });
    await submit();
    expect(request.post).not.toHaveBeenCalled();

    await act(async () => callbacks.callback('first'));
    await submit();
    expect(input.value).toBe('fixture@tip.edu.ph');
    expect(host.querySelector('button[type="submit"]').textContent).toContain('Resend reset link');
    await submit();
    expect(request.post).toHaveBeenCalledTimes(1);

    await act(async () => callbacks.callback('second'));
    await submit();
    expect(host.textContent).toContain('Try again in 20 seconds.');
    await act(async () => callbacks.callback('third'));
    await submit();
    expect(request.post.mock.calls.map(([, body]) => body)).toEqual(
      ['first', 'second', 'third'].map(recaptchaToken => ({ email: 'fixture@tip.edu.ph', recaptchaToken })),
    );
    expect(reset).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount());
    host.remove();
    delete window.grecaptcha;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct;
    jest.useRealTimers();
  }
});
