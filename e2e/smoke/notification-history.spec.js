const { test, expect } = require('@playwright/test');
const { skipStaffTutorials } = require('../core/staff-tutorial');

test.use({ serviceWorkers: 'block' });

for (const portal of ['patient', 'staff']) {
  test(portal + ' bell restores history and saves read, unread and delete actions', async ({ page }) => {
    const staff = portal === 'staff';
    const url = staff ? new URL('/', process.env.E2E_STAFF_URL || 'http://127.0.0.1:4174')
      : new URL('/appointments', process.env.E2E_PATIENT_URL || 'http://127.0.0.1:4173');
    const key = portal + '_notifications:42' + (staff ? ':Manila' : '');
    const access = 'fixture.' + Buffer.from(JSON.stringify({ id: 42, exp: Math.floor(Date.now() / 1000) + 300 })).toString('base64url') + '.fixture';
    await page.addInitScript(({ portal, key, access }) => {
      localStorage.setItem(portal + '_accessToken', access);
      localStorage.setItem(portal + '_refreshToken', '42:synthetic:fixture');
      if (!localStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify([
        { id: 'one', type: 'general', title: 'Synthetic notice', message: 'Test message', unread: true, time: new Date().toISOString() },
      ]));
    }, { portal, key, access });
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin !== url.origin) return route.abort();
      if (!['xhr', 'fetch'].includes(request.resourceType())) return route.continue();
      const json = body => route.fulfill({ json: body });
      if (target.pathname === '/staff/me/permissions') return json({ isAdmin: true, branch: 'Manila', modules: [], searchPatientPermissions: {} });
      if (target.pathname === '/staff/me/profile') return json({ firstName: 'Test', branch: 'Manila', isActive: true });
      if (target.pathname.startsWith('/settings/preferences')) return json({ ok: true, preferences: {} });
      const data = {
        getDashboardStats: { pendingRequests: 0 }, getCredentialStatus: 'Active', getUpdateTicket: null,
        getAppointmentStatus: null, myActiveAppointments: [], listOpenAppointments: [], countOpenAppointments: 0,
        myAppointmentHistory: [{ id: '1', scheduledDate: '2026-10-01', schedulerLabel: 'Synthetic visit', status: 'NoShow', location: 'QuezonCity', session: 'Morning' }],
      };
      return json({ ok: true, data });
    });
    await page.goto(url.href);
    if (staff) await skipStaffTutorials(page);
    else {
      await page.getByText('Appointment history', { exact: true }).click();
      await expect(page.getByText('Synthetic visit')).toBeVisible();
      await expect(page.getByText('Missed', { exact: true })).toBeVisible();
    }
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Notifications').click();
    await expect(page.getByText('Synthetic notice')).toBeVisible();
    await button('Mark as read').click();
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await button('Notifications').click();
    await button('Mark as unread').click();
    await expect(button('Mark as read')).toBeVisible();
    await button('Delete').click();
    await expect(page.getByText('Synthetic notice')).toHaveCount(0);
    expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe('[]');
  });
}
