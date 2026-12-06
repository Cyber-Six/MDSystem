const { test, expect } = require('@playwright/test');
const { signIn } = require('../core/auth');
const { skipStaffTutorials } = require('../core/staff-tutorial');
require('../core/sanitized-artifacts');

test.setTimeout(90_000);
test.use({ actionTimeout: 15_000 });

async function expectStock(page, quantity) {
  await page.getByRole('button', { name: 'Medical Items', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'E2E Medicine' }).getByText('E2E Medicine', { exact: true }).click();
  const total = page.getByText('Total Stock', { exact: true }).locator('..');
  await expect(total.getByText(String(quantity), { exact: true })).toBeVisible();
}

test('patient replaces a pending request, staff dispenses its replacement, and stock and status persist', async ({ page: patient, browser }) => {
  const patientUrl = process.env.E2E_PATIENT_URL;
  const staffUrl = process.env.E2E_STAFF_URL;
  const originalPurpose = 'E2E original request';
  const purpose = 'E2E replacement request';
  const originalRequest = patient.getByRole('row').filter({ hasText: originalPurpose });
  const staff = await browser.newPage();
  const patientRequest = patient.getByRole('row').filter({ hasText: purpose });
  const staffRequest = staff.getByRole('row').filter({ hasText: purpose });

  const submitRequest = async reason => {
    await patient.getByPlaceholder(/Headache, Fever/).fill(reason);
    await patient.locator('label').getByText('Arlegui', { exact: true }).click();
    await expect(patient.getByRole('radio', { name: 'Arlegui' })).toBeChecked();
    await patient.locator('label').getByText('E2E Medicine', { exact: true }).click();
    await expect(patient.getByRole('checkbox', { name: 'E2E Medicine', exact: true })).toBeChecked();
    await patient.getByRole('button', { name: 'Submit Medicine Request' }).click();
  };

  try {
    await test.step('Patient submits and replaces a pending request', async () => {
      await signIn(patient, patientUrl, process.env.E2E_PATIENT_EMAIL);
      await patient.goto(`${patientUrl}/medicine-request`);
      await submitRequest(originalPurpose);
      await expect(originalRequest.getByText('Pending', { exact: true })).toBeVisible();
      await patient.getByRole('dialog', { name: 'Request Submitted' }).getByRole('button', { name: 'OK', exact: true }).click();
      await submitRequest(purpose);
      await patient.getByRole('dialog', { name: 'You have a pending request' })
        .getByRole('button', { name: 'Cancel Old & Submit New' }).click();
      await expect(originalRequest.getByText('Cancelled', { exact: true })).toBeVisible();
      await expect(patientRequest.getByText('Pending', { exact: true })).toBeVisible();
    });

    await test.step('Branch staff verifies stock, reviews the request, and dispenses two units', async () => {
      await signIn(staff, staffUrl, process.env.E2E_STAFF_EMAIL);
      await staff.goto(`${staffUrl}/inventory`);
      await skipStaffTutorials(staff);
      await expectStock(staff, 5);
      await staff.getByRole('button', { name: /^Dispense Queue/ }).click();
      await staff.getByRole('button', { name: 'Arlegui', exact: true }).click();
      await expect(staffRequest.getByText('E2E Medicine', { exact: true })).toBeVisible();
      await staffRequest.getByRole('button', { name: 'Approve', exact: true }).click();
      const approval = staff.getByRole('heading', { name: 'Approve Request' }).locator('xpath=../..');
      await approval.getByRole('spinbutton').fill('2');
      const [approvalResponse] = await Promise.all([
        staff.waitForResponse(response => {
          const request = response.request();
          return request.method() === 'POST'
            && new URL(response.url()).pathname === '/medical-inventory/medicine-request/medical'
            && /\bmutation SetStatusMedicineRequest\b/.test(request.postDataJSON()?.query ?? '');
        }, { timeout: 15_000 }),
        approval.getByRole('button', { name: 'Approve', exact: true }).click(),
      ]);
      expect(approvalResponse.status(), 'Staff approval HTTP status').toBe(200);
      const approvalResult = await approvalResponse.json();
      expect(approvalResult.data?.setStatusMedicineRequest?.status, 'Staff approval result').toBe('Approved');
      await expect(staffRequest.getByText('Approved', { exact: true })).toBeVisible();
      await staffRequest.getByRole('button', { name: 'Dispense', exact: true }).click();
      await expect(staff.getByRole('heading', { name: 'Dispense Medicine' })).toBeVisible();
      await expect(staff.getByRole('spinbutton')).toHaveValue('2');
      await staff.getByRole('button', { name: 'Complete', exact: true }).click();
      await expect(staffRequest.getByRole('cell', { name: 'Completed', exact: true }).first()).toBeVisible();
    });

    await test.step('Fresh pages show three units remaining and the completed request', async () => {
      await staff.reload();
      await expectStock(staff, 3);
      await patient.reload();
      await expect(patientRequest.getByText('Completed', { exact: true })).toBeVisible();
      await expect(patientRequest.getByText('E2E Medicine (2 dispensed)', { exact: true })).toBeVisible();
      await staff.getByRole('button', { name: /^Dispense Queue/ }).click();
      await staff.getByRole('button', { name: 'Arlegui', exact: true }).click();
      await expect(staffRequest.getByText('2 dispensed', { exact: true })).toBeVisible();
    });
  } finally {
    await staff.close();
  }
});
