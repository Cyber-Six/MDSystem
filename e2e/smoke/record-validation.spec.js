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
