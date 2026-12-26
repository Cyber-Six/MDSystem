const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

const patientUrl = (process.env.E2E_PATIENT_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
const patientOrigin = new URL(patientUrl).origin;
const contact = { contactName: 'Synthetic Contact', relationship: 'Parent', contactNumber: '09170000000' };

async function openRecord(page, { role = 'Student', recordType, currentStep }) {
  const initial = !recordType;
  const draftKey = initial ? `initial-${role.toLowerCase()}` : 'record-update';
  const accessToken = `fixture.${Buffer.from(JSON.stringify({ id: 42, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.fixture`;
  await page.setViewportSize({ width: 393, height: 852 });
  await page.addInitScript(({ accessToken, draftKey, currentStep, recordType }) => {
    localStorage.setItem('patient_accessToken', accessToken);
    localStorage.setItem('patient_refreshToken', '42:synthetic:fixture');
    sessionStorage.setItem(`mds:patient-record-draft:v2:42:${draftKey}`, JSON.stringify({
      version: 1, savedAt: Date.now(), data: { currentStep, recordType, formData: {} },
    }));
  }, { accessToken, draftKey, currentStep, recordType });

  const mutations = [];
  await page.route('**/*', async route => {
    const request = route.request();
    if (request.method() !== 'POST') {
      return new URL(request.url()).origin === patientOrigin ? route.continue() : route.abort();
    }
    const { query = '' } = request.postDataJSON() || {};
    if (/^\s*mutation\b/.test(query)) mutations.push(query);
    return route.fulfill({ json: { data: {
      getCredentialStatus: initial ? 'Unverified' : 'Active',
      getMyPatientType: role,
      getPersonalRecord: { branch: 'Manila', sex: 'Male' },
      getUpdateTicket: null,
      getActiveUpdateTickets: [],
      emrProfile: { __typename: 'StudentProfile', programId: recordType === 'both' ? null : '1', program: 'Synthetic Program', year: 'Freshman' },
      emergencyContact: { firstContact: contact, secondContact: contact },
    } } });
  });
  await page.goto(patientUrl + (initial ? '/' : '/record-update'));
  return mutations;
}

const viewportSizes = [
  [320, 568], [360, 640], [393, 852], [414, 726], [414, 896],
  [740, 360], [896, 414], [768, 1024],
];

test('dashboard fills the visible area after browser toolbar changes and rotation', async ({ page }) => {
  await openRecord(page, { recordType: 'both', currentStep: 0 });
  await page.route('**/documents/requests', route => route.fulfill({ json: { success: true, documents: [] } }));
  await page.goto(patientUrl + '/');
  await expect(page.locator('.patient-dashboard')).toBeVisible();
  for (const [width, height] of viewportSizes) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('main').evaluate(main => [
      document.querySelector('[data-app-column] > header').getBoundingClientRect().top,
      main.getBoundingClientRect().bottom,
      main.scrollWidth - main.clientWidth,
    ])).toEqual([0, height, 0]);
  }
});

test('record actions stay inside the available area across phone and tablet sizes', async ({ page }) => {
  await openRecord(page, { recordType: 'both', currentStep: 0 });
  const header = page.locator('[data-app-column] > header');
  const footer = page.locator('.record-update-ui .record-form-footer');
  await expect(footer).toBeVisible();
  for (const [width, height] of viewportSizes) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await header.boundingBox()).y).toBe(0);
    await expect(footer.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
    await expect(footer.getByRole('button', { name: 'Next' })).toBeInViewport({ ratio: 1 });
    expect(await page.locator('main').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('a panned viewport moves the record screen only while editing', async ({ page }) => {
  await openRecord(page, { recordType: 'both', currentStep: 0 });
  const progress = page.locator('.record-update-ui .record-form-header');
  const shell = page.locator('[data-app-shell]');
  await expect(progress).toHaveCSS('position', 'sticky');
  const original = await shell.boundingBox();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 48 });
    visualViewport.dispatchEvent(new Event('scroll'));
  });
  expect(await shell.boundingBox()).toEqual(original);

  const field = page.locator('.record-update-ui input:not([type=hidden]):visible').last();
  await field.click();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 370 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(progress).toHaveCSS('position', 'static');
  expect(await shell.boundingBox()).toMatchObject({ y: 48, height: 370 });
  const actions = await page.locator('.record-form-footer > div').boundingBox();
  expect(actions.y + actions.height).toBeLessThanOrEqual(48 + 370);
  await expect.poll(async () => {
    const box = await field.boundingBox();
    return box.y >= 48 + 56 && box.y + box.height <= actions.y;
  }).toBe(true);
  await field.blur();
  await page.evaluate(() => {
    delete visualViewport.offsetTop;
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(progress).toHaveCSS('position', 'sticky');
  expect(await shell.boundingBox()).toEqual(original);
});

test('the record screen accounts for each safe area once', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Safe-area emulation uses Chrome DevTools');
  await openRecord(page, { recordType: 'both', currentStep: 0 });
  const footer = page.locator('.record-update-ui .record-form-footer');
  await expect(footer).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const bounds = () => page.evaluate(() => {
    const header = document.querySelector('[data-app-column] > header').getBoundingClientRect();
    const actions = document.querySelector('.record-form-footer > div').getBoundingClientRect();
    return [header.top, header.bottom, innerHeight - actions.bottom];
  });
  const [top, bottom, gap] = await bounds();
  expect(top).toBe(0);
  expect(gap).toBeLessThanOrEqual(12);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 48, bottom: 34 } });
  await expect.poll(bounds).toEqual([0, bottom + 48, gap + 34]);
});

for (const role of ['Student', 'Employee']) {
  test(`${role} initial submission returns to and focuses the first invalid field`, async ({ page }) => {
    const mutations = await openRecord(page, { role, currentStep: 5 });
    const form = page.getByRole('dialog', { name: 'Complete Your Medical Record' });
    await form.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(form.locator('[data-record-validation-summary]')).toContainText('Surname is required');
    await expect(form.getByLabel('Surname')).toBeFocused();
    await expect(form.getByLabel('Surname')).toHaveClass(/record-validation-target/);
    expect(mutations).toEqual([]);
  });
}

const updates = [
  { recordType: 'both', currentStep: 3, message: 'Please select a program', field: '[data-record-field="programId"]' },
  { recordType: 'medical', currentStep: 2, message: 'Please fill in all Lifestyle Habits', field: '[name="smoker"]', accordion: 'Lifestyle Habits' },
  { recordType: 'dental', currentStep: 2, message: 'Please indicate whether you have visited a dentist', field: '[data-record-field="firstTimeDentist"]', accordion: 'Dentist Visits' },
];

for (const { recordType, currentStep, message, field, accordion } of updates) {
  test(`${recordType} update submission reveals and focuses the first invalid field`, async ({ page }) => {
    const mutations = await openRecord(page, { recordType, currentStep });
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.locator('[data-record-validation-summary]')).toContainText(message);
    if (accordion) {
      await expect(page.getByRole('button', { name: accordion, exact: true })).toHaveAttribute('aria-expanded', 'true');
    }
    const control = page.locator(field).first();
    await expect(control).toBeFocused();
    await expect(control).toHaveClass(/record-validation-target/);
    await expect(control).toBeInViewport();
    expect(mutations).toEqual([]);
  });
}
