/// <reference lib="dom" />

import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { getApiBaseUrl } from '../core';

const callbackUrl = 'mdsystem://recaptcha';

export async function requestRecaptchaToken(): Promise<string | null> {
  const challengeUrl = getApiBaseUrl().replace(/\/+$/, '') + '/auth/captcha';
  if (Platform.OS !== 'web') {
    const result = await WebBrowser.openAuthSessionAsync(challengeUrl, callbackUrl);
    if (result.type !== 'success') return null;
    const prefix = callbackUrl + '#token=';
    return result.url.startsWith(prefix) ? decodeURIComponent(result.url.slice(prefix.length)) : null;
  }

  const challenge = new URL(challengeUrl);
  challenge.searchParams.set('opener', window.location.origin);
  const popup = window.open(challenge.href, '_blank', 'popup,width=500,height=680');
  if (!popup) throw new Error('Allow pop-ups to open the security check.');

  return new Promise((resolve) => {
    function finish(token: string | null) {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closed);
      window.clearTimeout(timeout);
      popup?.close();
      resolve(token);
    }
    function onMessage(event: MessageEvent) {
      if (event.origin === challenge.origin && event.source === popup &&
          event.data?.type === 'mdsystem-recaptcha' && typeof event.data.token === 'string') {
        finish(event.data.token);
      }
    }
    window.addEventListener('message', onMessage);
    const closed = window.setInterval(() => {
      if (popup.closed) finish(null);
    }, 500);
    const timeout = window.setTimeout(() => finish(null), 300_000);
  });
}
