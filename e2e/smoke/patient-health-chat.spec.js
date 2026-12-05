const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

const portal = new URL('/health-chat', process.env.E2E_PATIENT_URL || 'http://127.0.0.1:4173');
const message = id => {
  const stamp = new Date(Date.UTC(2025, 0, 1, 0, id)).toISOString();
  return { id: String(id), text: `Synthetic message ${id}`, stamp, cursor: `${stamp}|${id}`, userType: 'Patient', userId: '42' };
};

async function openChat(page, status, messages) {
  await page.setViewportSize({ width: 393, height: 852 });
  const access = `fixture.${Buffer.from(JSON.stringify({ id: 42, exp: Math.floor(Date.now() / 1000) + 300 })).toString('base64url')}.fixture`;
  await page.addInitScript(token => {
    localStorage.setItem('patient_accessToken', token);
    localStorage.setItem('patient_refreshToken', '42:synthetic:fixture');
  }, access);

  let refreshed = false;
  await page.route('**/*', route => {
    const request = route.request();
    if (request.method() !== 'POST') return new URL(request.url()).origin === portal.origin ? route.continue() : route.abort();
    const { query = '', variables = {} } = request.postDataJSON() || {};
    const chat = { id: '1', patientId: '42', status, purpose: 'Synthetic consultation' };
    const data = {};
    if (query.includes('getCredentialStatus')) data.getCredentialStatus = 'Active';
    if (query.includes('getUpdateTicket')) data.getUpdateTicket = null;
    if (query.includes('getMyTickets')) {
      const matches = !variables.status || variables.status === status;
      data.getMyTickets = { chats: matches ? [chat] : [], total: matches ? 1 : 0 };
    }
    if (query.includes('getMyTicket(')) data.getMyTicket = chat;
    if (query.includes('getTicketMessages')) {
      data.getTicketMessages = variables.before ? [message(1)] : messages;
      if (refreshed && !variables.before) {
        data.getTicketMessages = messages.map((item, index) => index === messages.length - 1 ? { ...item, text: 'Refreshed final message' } : item);
      }
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto(portal.href);
  return async () => {
    refreshed = true;
    await page.getByRole('button', { name: 'Refresh current page', exact: true }).evaluate(button => button.click());
    await expect(page.getByText('Refreshed final message', { exact: true })).toBeAttached();
  };
}

test('refresh keeps the reader at the same place in a closed conversation', async ({ page }) => {
  const refresh = await openChat(page, 'Closed', Array.from({ length: 24 }, (_, index) => message(index + 1)));
  const history = page.getByRole('region', { name: 'Previous conversation messages' });
  await expect(history.getByText('Synthetic message 24', { exact: true })).toBeAttached();
  await expect.poll(() => history.evaluate(node => node.scrollTop)).toBeGreaterThan(45);
  await history.evaluate(node => { node.scrollTop = 45; });
  await refresh();
  expect(await history.evaluate(node => node.scrollTop)).toBe(45);
});

test('refresh preserves an unsent chat draft and leaves exhausted history exhausted', async ({ page }) => {
  const refresh = await openChat(page, 'Ongoing', Array.from({ length: 50 }, (_, index) => message(index + 2)));
  const composer = page.getByRole('textbox', { name: 'Message to medical staff' });
  await composer.fill('Synthetic unsent draft');
  const loadOlder = page.getByRole('button', { name: 'Load older messages', exact: true });
  await loadOlder.click();
  await expect(page.getByText('Synthetic message 1', { exact: true })).toBeAttached();
  await expect(loadOlder).toHaveCount(0);
  await refresh();
  await expect(composer).toHaveValue('Synthetic unsent draft');
  await expect(loadOlder).toHaveCount(0);
});
