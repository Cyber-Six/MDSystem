const { test, expect } = require('@playwright/test');

const portal = new URL('/', process.env.E2E_PATIENT_URL || 'http://127.0.0.1:4173');
const poster = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNUsAAAAASUVORK5CYII=', 'base64');

test('announcement rotation keeps poster elements and shares the download with the details modal', async ({ page }) => {
  const access = `fixture.${Buffer.from(JSON.stringify({ id: 42, exp: Math.floor(Date.now() / 1000) + 300 })).toString('base64url')}.fixture`;
  await page.addInitScript(token => {
    localStorage.setItem('patient_accessToken', token);
    localStorage.setItem('patient_refreshToken', '42:synthetic:fixture');
  }, access);

  const announcements = ['First', 'Second'].map((label, index) => ({
    id: index + 1, label, pubmat: `poster-${index + 1}`, created_at: '2026-01-01T00:00:00Z',
  }));
  const requests = [];
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/announcement') return route.fulfill({ json: { success: true, data: announcements } });
    if (url.pathname.startsWith('/media/record/announcement/')) {
      requests.push(url.pathname.split('/').pop());
      return route.fulfill({ contentType: 'image/png', body: poster });
    }
    if (url.pathname === '/documents/requests') {
      return route.fulfill({ json: { success: true, documents: [] } });
    }
    if (request.method() === 'POST') {
      return route.fulfill({ json: { data: {
        getCredentialStatus: 'Active',
        getUpdateTicket: null,
        getPatientDashboardData: { appointment: null, medicineReqs: [], updateTicket: null, chatData: { chats: [], total: 0 } },
      } } });
    }
    return url.origin === portal.origin ? route.continue() : route.abort();
  });

  await page.goto(portal.href);
  const first = page.getByAltText('First', { exact: true });
  const second = page.getByAltText('Second', { exact: true });
  await expect(first).toBeVisible();
  await first.evaluate(img => { img.dataset.visited = 'true'; });
  expect(requests).toEqual(['poster-1']);

  await page.getByRole('button', { name: 'Go to announcement 2' }).click();
  await expect(second).toBeVisible();
  await expect(first).toBeHidden();
  await expect(first).toBeAttached();
  await page.getByRole('button', { name: 'Go to announcement 1' }).click();
  await expect(first).toBeVisible();
  await expect(first).toHaveAttribute('data-visited', 'true');

  const firstSource = await first.getAttribute('src');
  await page.getByRole('button', { name: 'View announcement: First' }).press('Enter');
  await expect(page.getByRole('dialog').getByAltText('First')).toHaveAttribute('src', firstSource);
  expect(requests).toEqual(['poster-1', 'poster-2']);
});
