const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

const portal = new URL('/health-chat', process.env.E2E_PATIENT_URL || 'http://127.0.0.1:4173');
const message = id => {
  const stamp = new Date(Date.UTC(2025, 0, 1, 0, id)).toISOString();
  return { id: String(id), text: `Synthetic message ${id}`, stamp, cursor: `${stamp}|${id}`, userType: 'Patient', userId: '42' };
};

async function openChat(page, status, messages, submissions = []) {
  await page.setViewportSize({ width: 393, height: 852 });
  const access = `fixture.${Buffer.from(JSON.stringify({ id: 42, exp: Math.floor(Date.now() / 1000) + 300 })).toString('base64url')}.fixture`;
  await page.addInitScript(token => {
    localStorage.setItem('patient_accessToken', token);
    localStorage.setItem('patient_refreshToken', '42:synthetic:fixture');
  }, access);

  let refreshed = false;
  let raised = false;
  await page.route('**/*', route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' && pathname === '/media/upload-limit') {
      return route.fulfill({ json: { fileSizeMB: 5 } });
    }
    if (request.method() === 'GET' && ['/settings', '/info/maintenance', '/automation-inbox', '/documents/my', '/documents/requests', '/announcement', '/auth/session'].includes(pathname)) {
      return route.fulfill({ json: {} });
    }
    if (request.method() !== 'POST') return new URL(request.url()).origin === portal.origin ? route.continue() : route.abort();
    const { query = '', variables = {} } = request.postDataJSON() || {};
    const chat = { id: '1', patientId: '42', status, purpose: 'Synthetic consultation' };
    const data = {};
    if (query.includes('getCredentialStatus')) data.getCredentialStatus = 'Active';
    if (query.includes('getUpdateTicket')) data.getUpdateTicket = null;
    if (query.includes('getMyTickets')) {
      const matches = status && (!variables.status || variables.status === status);
      data.getMyTickets = { chats: matches ? [chat] : [], total: matches ? 1 : 0 };
    }
    if (query.includes('myChatRestrictions')) data.myChatRestrictions = [];
    if (query.includes('createTicket(')) {
      submissions.push(variables.input);
      data.createTicket = { success: true, chat: { ...chat, ...variables.input, status: 'Open' } };
    }
    if (query.includes('requestChatPriority(')) {
      raised = true;
      data.requestChatPriority = true;
    }
    if (query.includes('getMyTicket(')) data.getMyTicket = { ...chat, urgent: raised, urgencyRequested: raised };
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

test('mobile navigation and chat controls remain reachable as the visible viewport changes', async ({ page }) => {
  await openChat(page, 'Ongoing', Array.from({ length: 50 }, (_, i) => message(i + 1)));
  const menu = page.getByRole('button', { name: 'Open navigation' });
  const title = page.getByRole('heading', { name: 'Health Chat', exact: true });
  const composer = page.getByRole('textbox', { name: 'Message to medical staff' });
  await expect(page.getByText('Synthetic message 50', { exact: true })).toBeAttached();
  await expect.poll(() => page.locator('main').evaluate(main => main.scrollTop)).toBe(0);
  for (const size of [{ width: 393, height: 852 }, { width: 393, height: 480 }, { width: 740, height: 393 }]) {
    await page.setViewportSize(size);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(title).toBeInViewport({ ratio: 1 });
    await composer.click();
    await composer.fill('Synthetic mobile draft');
    await expect(composer).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Send message' })).toBeInViewport({ ratio: 1 });
    await menu.click();
    await page.getByRole('link', { name: 'My Documents' }).click();
    await expect(page.getByRole('heading', { name: 'My Documents', exact: true })).toBeVisible();
    await menu.click();
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await menu.click();
    await page.getByRole('link', { name: 'Health Chat', exact: true }).click();
    await expect(title).toBeInViewport({ ratio: 1 });
  }
});

test('the dashboard follows a keyboard-sized visual viewport when it pans', async ({ page }) => {
  await openChat(page, 'Ongoing', [message(1)]);
  const menu = page.getByRole('button', { name: 'Open navigation' });
  const composer = page.getByRole('textbox', { name: 'Message to medical staff' });
  expect(await composer.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  const shell = page.locator('[data-app-shell]');
  const initialBounds = await shell.boundingBox();
  const initialScale = await page.evaluate(() => visualViewport.scale);
  await composer.click();
  await composer.fill('Synthetic keyboard draft');
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 470 });
    visualViewport.dispatchEvent(new Event('resize'));
    Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 92 });
    visualViewport.dispatchEvent(new Event('scroll'));
  });
  await expect.poll(() => shell.evaluate(el => {
    const box = el.getBoundingClientRect();
    return [box.top, box.bottom];
  })).toEqual([92, 562]);
  await expect(menu).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => visualViewport.scale)).toBe(initialScale);
  await composer.scrollIntoViewIfNeeded();
  const bounds = await composer.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(92);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(562);
  await composer.blur();
  await page.evaluate(() => {
    delete visualViewport.height;
    delete visualViewport.offsetTop;
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
  });
  await expect.poll(() => shell.boundingBox()).toEqual(initialBounds);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(initialScale);
  await expect(composer).toHaveValue('Synthetic keyboard draft');
});

test('patient confirms urgency before submitting a new Health Chat request', async ({ page }) => {
  const submissions = [];
  await openChat(page, null, [], submissions);
  await page.getByRole('button', { name: 'Start Health Chat' }).click();
  const purpose = 'I noticed a possible side effect after taking my medicine.';
  await page.locator('form textarea').fill(purpose);
  const urgent = page.getByRole('checkbox', { name: 'Mark as urgent' });
  await expect(urgent).not.toBeChecked();
  const guidance = page.locator('#urgency-guidance');
  await expect(guidance).toBeHidden();
  await urgent.check();
  await expect(guidance).toContainText('new side effect');
  await expect(page.getByRole('textbox', { name: 'Health concern' })).toHaveAttribute('placeholder', /medicine name/);
  await urgent.uncheck();
  await expect(guidance).toBeHidden();
  await urgent.check();
  const send = page.getByRole('button', { name: 'Send Urgent Request' });
  const modal = page.getByRole('dialog', { name: 'Send urgent request?' });
  await send.click();
  await expect(modal).toContainText('medication side effect');
  await expect(modal).toContainText('flagged as urgent in the clinic queue');
  await expect(modal).toContainText('A reply may take time');
  await expect(modal).toContainText('Do not wait for chat');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(urgent).toBeChecked();
  await expect(page.locator('form textarea')).toHaveValue(purpose);
  expect(submissions).toHaveLength(0);
  await send.click();
  await modal.getByRole('button', { name: 'Send urgent request' }).click();
  await expect(page.getByText('Marked urgent', { exact: true })).toBeVisible();
  expect(submissions).toEqual([expect.objectContaining({ purpose, urgent: true })]);
});

test('patient reviews priority on the latest ticket without opening history', async ({ page }) => {
  const queries = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.postData()?.includes('getMyTickets(')) queries.push(request.postDataJSON().variables);
  });
  await openChat(page, 'Ongoing', []);
  await expect(page.getByText('Ticket #1')).toBeVisible();
  expect(queries.length).toBeGreaterThan(0);
  for (const query of queries) expect(query).toMatchObject({ status: null, offset: 0, limit: 1 });
  const review = page.getByRole('button', { name: 'Request priority review' });
  await review.click();
  const modal = page.getByRole('dialog', { name: 'Request priority review?' });
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await review.click();
  await modal.getByRole('button', { name: 'Request review' }).click();
  await expect(page.getByText('Marked urgent', { exact: true })).toBeVisible();
});
