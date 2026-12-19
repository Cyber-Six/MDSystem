const { test, expect } = require('@playwright/test');

const withLoginPath = (baseUrl, fallback) => `${(baseUrl || fallback).replace(/\/+$/, '')}/auth/login`;
const portals = [
  { name: 'patient', url: withLoginPath(process.env.E2E_PATIENT_URL, 'http://127.0.0.1:4173'), title: 'Patient Portal' },
  { name: 'staff', url: withLoginPath(process.env.E2E_STAFF_URL, 'http://127.0.0.1:4174'), title: 'Staff Portal' },
];

for (const width of [320, 393, 768, 1366]) {
  test(`patient sign-in form and registration are available on load at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await page.route('https://www.google.com/**', route => route.abort());
    await page.route('https://accounts.google.com/**', route => route.abort());
    await page.goto(portals[0].url);

    const account = page.getByRole('region', { name: 'Patient account' });
    await expect(account.getByLabel('Email address')).toBeInViewport();
    await expect(account.getByLabel('Password', { exact: true })).toBeInViewport();
    for (const name of ['Sign in', 'Create Account']) {
      const action = account.getByRole('button', { name, exact: true });
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }

    const welcome = page.getByRole('complementary', { name: 'Welcome to MDSystem' });
    if (width >= 768) {
      await expect(welcome).toBeVisible();
      const hero = await welcome.boundingBox();
      expect(hero.x + hero.width).toBeLessThanOrEqual((await account.boundingBox()).x);
      await expect(welcome.getByRole('button')).toHaveCount(0);
    } else {
      await expect(welcome).toBeHidden();
    }

    await account.getByRole('button', { name: 'Create Account' }).click();
    await expect(account.getByRole('heading', { name: 'Create Account' })).toBeVisible();
    await expect(account.getByLabel('Confirm Password')).toBeVisible();
    await expect(account.getByRole('group', { name: 'Registration', exact: true })).toBeFocused();
    await account.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(account.getByRole('textbox', { name: 'Email address' })).toBeVisible();
  });
}

test('patient account actions remain reachable on short phones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 320 });
  await page.route('https://www.google.com/**', route => route.abort());
  await page.route('https://accounts.google.com/**', route => route.abort());
  await page.goto(portals[0].url);
  await page.getByRole('button', { name: 'Create Account', exact: true }).click();
  await expect(page.locator('.auth-enter-register:visible').first()).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  const signIn = page.getByRole('group', { name: 'Sign in', exact: true });
  await expect(signIn).toBeVisible();
  const email = signIn.getByRole('textbox', { name: 'Email address', exact: true });
  await expect(email).toBeVisible();
  await email.scrollIntoViewIfNeeded();
  await expect(email).toBeInViewport({ ratio: 1 });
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
    await expect(page.getByRole('heading', { name: portal.title })).toBeVisible();

    await page.getByLabel('Email address').fill('gui-smoke@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('incorrect-test-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
    await expect(page.getByLabel('Email address')).toHaveValue('gui-smoke@example.invalid');
  });
}
