const { test, expect } = require('@playwright/test');
const esbuild = require('esbuild');

test('Add Staff requires an eligible employee and template, preserves failed input and refreshes on success', async ({ page }) => {
  const bundle = await esbuild.build({
    stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import StaffAccounts from './mds-staff/src/modules/role-management/components/staff-accounts';
      createRoot(document.getElementById('root')).render(<StaffAccounts />);
    ` },
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"test"' },
    plugins: [{ name: 'isolated-staff', setup(build) {
      build.onResolve({ filter: /^(?:react|react-dom)(?:\/.*)?$/ }, args => ({ path: require.resolve(args.path) }));
      build.onResolve({ filter: /\/(packages-core-adapter|account-avatar|activity-log|use-banner|permissions-context|tutorial-steps)$/ },
        args => ({ path: args.path, namespace: 'fixtures' }));
      build.onLoad({ filter: /.*/, namespace: 'fixtures' }, () => ({ contents: `
        export default () => null;
        export const useBanner = () => ({showBanner: () => {}});
        export const usePermissions = () => ({isAdmin:true});
        export const tutorialStep = () => ({});
        export const axiosRequest = {post: (url, body) => window.graphql(url, body)};
      ` }));
    } }],
  });
  const employee = { id: '72', identity: 'Employee', name: 'Test Employee', email: 'example.mds@tip.edu.ph' };
  const staff = [{ ...employee, id: '71', name: 'Pending Employee', status: 'Pending', branch: 'Manila', role: 'Nurse' }];
  const updates = [];
  const attempts = [];
  await page.route('**/*', route => route.abort());
  await page.exposeFunction('graphql', (url, { query, variables }) => {
    expect(url).toBe('/rolemanagement/admin');
    const data = {};
    if (query.includes('listStaffAccounts')) data.listStaffAccounts = { staff };
    else if (query.includes('listPermissionTemplates')) data.listPermissionTemplates = { templates: [{ id: '7', label: 'Nurse', permissionCount: 1 }] };
    else if (query.includes('searchUsers')) data.searchUsers = { users: [employee, { ...employee, id: '73', name: 'Test Student', identity: 'Student' }] };
    else if (query.includes('updateStaffAccount')) {
      updates.push(variables);
      staff[0].status = 'Active';
      data.updateStaffAccount = { ok: true, staff: staff[0] };
    }
    else if (query.includes('createMedicalPersonnel')) {
      attempts.push(variables.input);
      if (attempts.length === 1) data.createMedicalPersonnel = { ok: false, message: 'Assignment failed' };
      else {
        staff.push({ ...employee, role: variables.input.role, branch: variables.input.designation, status: 'Active' });
        data.createMedicalPersonnel = { ok: true };
      }
    } else throw Error('Unexpected operation');
    return { data: { data } };
  });
  await page.setContent('<div id="root"></div>');
  page.on('pageerror', error => { throw error; });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByRole('button', { name: 'Add Staff', exact: true }).click();
  const modal = page.locator('[data-tutorial-view="management-add-staff"]');
  await modal.getByPlaceholder(/juan/i).fill('Test');
  await expect(modal.getByRole('button', { name: /Test Student/ })).toBeDisabled();
  await modal.getByRole('button', { name: /Test Employee/ }).click();
  const save = modal.getByRole('button', { name: 'Add Staff' });
  await expect(save).toBeDisabled();
  await modal.getByRole('combobox').first().selectOption('Nurse');
  await modal.getByRole('combobox').last().selectOption('Manila');
  await save.click();
  await expect(modal.getByText('Assignment failed')).toBeVisible();
  await save.click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText('Test Employee', { exact: true })).toBeVisible();
  await page.getByText('Pending Employee', { exact: true }).click();
  await page.getByRole('button', { name: 'Activate Staff Account' }).click();
  await expect(page.getByText('Confirm Account Update')).toBeVisible();
  expect(updates).toHaveLength(0);
  await page.getByRole('button', { name: 'Update Account', exact: true }).click();
  await expect(page.locator('tr').filter({ hasText: 'Pending Employee' })).toContainText('Active');
  expect(updates).toEqual([{ userId: '71', status: 'Active', role: 'Nurse', templateId: '7' }]);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual({ userId: '72', title: 'Staff', role: 'Nurse', templateId: '7', designation: 'Manila' });
});
