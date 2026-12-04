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
