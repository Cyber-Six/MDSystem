const { test, expect } = require('@playwright/test');

const withLoginPath = (baseUrl, fallback) => `${(baseUrl || fallback).replace(/\/+$/, '')}/auth/login`;
const portals = [
  { name: 'patient', url: withLoginPath(process.env.E2E_PATIENT_URL, 'http://127.0.0.1:4173'), title: 'Patient Portal' },
  { name: 'staff', url: withLoginPath(process.env.E2E_STAFF_URL, 'http://127.0.0.1:4174'), title: 'Staff Portal' },
];

for (const width of [320, 393, 1366]) {
  test(`patient account actions are visible and tappable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await page.route('https://www.google.com/**', route => route.abort());
    await page.route('https://accounts.google.com/**', route => route.abort());
    const account = page.getByRole('navigation', { name: 'Patient account' });

    await page.goto(portals[0].url);
    for (const name of ['Sign In', 'Create Account']) {
      const action = account.getByRole('button', { name, exact: true });
      await expect(action).toBeInViewport();
      expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await account.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByLabel('Email address')).toBeVisible();
    await page.goto(portals[0].url);
    await account.getByRole('button', { name: 'Create Account', exact: true }).click();
    await expect(page.getByLabel('Confirm Password')).toBeVisible();
  });
}

test('patient landing keeps carousel controls clear of the bottom edge on short phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 320 });
  await page.route('https://www.google.com/**', route => route.abort());
  await page.route('https://accounts.google.com/**', route => route.abort());
  await page.goto(portals[0].url);

  const counter = page.getByText(/^[1-4] \/ 4$/);
  const swipeHint = page.getByText('Swipe to navigate', { exact: true });
  await swipeHint.scrollIntoViewIfNeeded();
  await expect(swipeHint).toBeInViewport({ ratio: 1 });
  const counterBounds = await counter.boundingBox();
  const hintBounds = await swipeHint.boundingBox();
  expect(counterBounds.y + counterBounds.height).toBeLessThan(hintBounds.y);
});

test('patient auto-submits a complete code pasted after a partial entry', async ({ page }) => {
  await page.route('https://www.google.com/**', route => route.abort());
  await page.route('https://accounts.google.com/**', route => route.abort());
  await page.route('**/auth/login', route => route.request().method() === 'POST'
    ? route.fulfill({ json: { ok: true, LoginKey: 'synthetic-login' } })
    : route.continue());
  await page.route('**/auth/email/2fa', route => route.fulfill({ json: { ok: true } }));
  await page.route('**/auth/email/2fa/verify', route => route.fulfill({
    status: 400,
    json: { error: 'INVALID_OTP' },
  }));
  await page.goto(portals[0].url);
  await page.getByRole('navigation', { name: 'Patient account' }).getByRole('button', { name: 'Sign In' }).click();
  await page.getByLabel('Email address').fill('fixture@tip.edu.ph');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const fields = page.getByRole('group', { name: 'Six-digit verification code' }).locator('input');
  await fields.first().fill('9');
  const [verificationRequest] = await Promise.all([
    page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/auth/email/2fa/verify'),
    fields.nth(1).evaluate(input => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '012 345');
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }),
  ]);
  expect(verificationRequest.postDataJSON().otp).toBe('012345');
  await expect(page.getByText('Invalid verification code. Please try again.')).toBeVisible();
});

for (const portal of portals) {
  test(`${portal.name} portal renders and handles an invalid login`, async ({ page }) => {
    // Keep the smoke test isolated from Google services and real backend accounts.
    await page.route('https://www.google.com/**', route => route.abort());
    await page.route('https://accounts.google.com/**', route => route.abort());
    await page.route('**/auth/login', async route => {
      if (route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      expect(route.request().postDataJSON()).toMatchObject({
        email: 'gui-smoke@example.invalid',
        password: 'incorrect-test-password',
      });
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }),
      });
    });

    await page.goto(portal.url);
    await expect(page.getByRole('button', { name: /^(?:Sign In|Open login panel)$/ })).toBeVisible();
    await page.getByRole('button', { name: /^(?:Sign In|Open login panel)$/ }).click();
    await expect(page.getByRole('heading', { name: portal.title })).toBeVisible();

    await page.getByLabel('Email address').fill('gui-smoke@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('incorrect-test-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
    await expect(page.getByLabel('Email address')).toHaveValue('gui-smoke@example.invalid');
  });
}
