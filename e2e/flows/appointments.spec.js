const { test, expect } = require('@playwright/test');
const { signIn } = require('../core/auth');
const { skipStaffTutorials } = require('../core/staff-tutorial');
require('../core/sanitized-artifacts');

test.setTimeout(90_000);
test.use({ actionTimeout: 15_000, timezoneId: 'Asia/Manila' });

test('patient books, staff approves and records attendance, patient sees the status', async ({ page: patient, browser }) => {
  const patientUrl = process.env.E2E_PATIENT_URL;
  const staffUrl = process.env.E2E_STAFF_URL;
  const purpose = 'E2E appointment attendance';
  const appointmentCard = patient.locator('section').filter({
    has: patient.getByRole('heading', { name: 'E2E Appointment', exact: true }),
  });
  const staff = await browser.newPage({ timezoneId: 'Asia/Manila' });
  const details = staff.locator('[data-tutorial-view="appointment-detail-modal"]');

  try {
    await test.step('Patient submits a morning appointment', async () => {
      await signIn(patient, patientUrl, process.env.E2E_ALT_PATIENT_EMAIL);
      await patient.goto(`${patientUrl}/appointments`);
      await expect(patient.getByRole('heading', { name: 'Select Appointment Type' })).toBeVisible();
      const appointment = patient.getByRole('button', { name: /^E2E Appointment\b/ });
      const pagination = patient.getByRole('navigation', { name: 'Appointment types pagination' });
      const nextPage = pagination.getByRole('button', { name: 'Next types' });
      let pageNumber = 1;
      while (!(await appointment.isVisible()) && await nextPage.isVisible() && await nextPage.isEnabled()) {
        await nextPage.click();
        pageNumber += 1;
        await expect(pagination.getByRole('status')).toHaveText(new RegExp(`\\bPage ${pageNumber}\\b`));
      }
      await appointment.click();
      const clinicDay = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila', month: 'long', day: 'numeric',
      }).format(new Date());
      await patient.getByRole('button', { name: `${clinicDay}, open`, exact: true }).click();
      await patient.getByText('Morning', { exact: true }).click();
      await patient.getByRole('button', { name: 'Next', exact: true }).click();
      await patient.getByPlaceholder(/Briefly describe the reason/).fill(purpose);
      await patient.getByRole('button', { name: 'Submit Appointment' }).click();
      await expect(appointmentCard.getByText('Pending', { exact: true })).toBeVisible();
      await expect(appointmentCard.getByText(purpose, { exact: true })).toBeVisible();
    });

    await test.step('Branch staff finds and approves the request', async () => {
      await signIn(staff, staffUrl, process.env.E2E_STAFF_EMAIL);
      await staff.goto(`${staffUrl}/appointments`);
      await expect(staff.getByRole('main').getByRole('heading', { name: 'Appointments', exact: true })).toBeVisible();
      await skipStaffTutorials(staff);
      await staff.getByTitle(purpose, { exact: true }).click();
      await expect(details.getByRole('heading', { name: /^Appointment #/ })).toBeVisible();
      await expect(details.getByText(purpose, { exact: true })).toBeVisible();
      await expect(details.getByText('Pending', { exact: true }).first()).toBeVisible();
      const approve = details.getByRole('button', { name: 'Approve', exact: true });
      await expect(approve).toBeEnabled();
      const [approvalResponse] = await Promise.all([
        staff.waitForResponse(response => {
          const request = response.request();
          return request.method() === 'POST'
            && new URL(response.url()).pathname === '/appointment/medical'
            && /\bmutation RespondAppointment\b/.test(request.postDataJSON()?.query ?? '')
            && request.postDataJSON()?.variables?.status === 'Scheduled';
        }, { timeout: 15_000 }),
        approve.click(),
      ]);
      expect(approvalResponse.status(), 'Appointment approval HTTP status').toBe(200);
      const approval = await approvalResponse.json();
      expect(approval.data?.respondAppointment?.status, 'Appointment approval result').toBe('Scheduled');
      await expect(details).toBeHidden();
      await patient.reload();
      await expect(appointmentCard.getByText('Scheduled', { exact: true })).toBeVisible();
    });

    await test.step('Staff records attendance and the patient sees the persisted status', async () => {
      await staff.getByRole('button', { name: /^Scheduled\b/ }).click();
      await staff.getByTitle(purpose, { exact: true }).click();
      await details.getByRole('button', { name: 'Check In', exact: true }).click();
      await expect(details.getByText('Checked in', { exact: true })).toBeVisible();
      await patient.reload();
      await expect(appointmentCard.getByText('Checked in', { exact: true })).toBeVisible();
      await expect(appointmentCard.getByText(purpose, { exact: true })).toBeVisible();
    });
  } finally {
    await staff.close();
  }
});
