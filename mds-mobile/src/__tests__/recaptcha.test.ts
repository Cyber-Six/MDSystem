import * as WebBrowser from 'expo-web-browser';
import { requestRecaptchaToken } from '../config/recaptcha';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(), WebBrowserResultType: { CANCEL: 'cancel' } }));
jest.mock('../core', () => ({ getApiBaseUrl: () => 'https://patient.example.test' }));

const openAuthSession = jest.mocked(WebBrowser.openAuthSessionAsync);

test('opens the patient challenge and returns the token from the app callback', async () => {
  openAuthSession.mockResolvedValueOnce({
    type: 'success',
    url: 'mdsystem://recaptcha#token=synthetic%2Btoken',
  });
  await expect(requestRecaptchaToken()).resolves.toBe('synthetic+token');
  expect(openAuthSession).toHaveBeenCalledWith(
    'https://patient.example.test/auth/captcha', 'mdsystem://recaptcha',
  );
});

test('handles dismissal and ignores unexpected callback URLs', async () => {
  openAuthSession.mockResolvedValueOnce({ type: WebBrowser.WebBrowserResultType.CANCEL }).mockResolvedValueOnce({
    type: 'success',
    url: 'mdsystem://unexpected#token=synthetic-token',
  });
  await expect(requestRecaptchaToken()).resolves.toBeNull();
  await expect(requestRecaptchaToken()).resolves.toBeNull();
});
