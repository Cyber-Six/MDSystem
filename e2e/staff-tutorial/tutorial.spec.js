const { expect, test } = require('@playwright/test');
const { skipStaffTutorials } = require('../core/staff-tutorial');

const permissions = [
  'medicalRecords', 'pendingRequests', 'appointments',
  'inventory', 'healthChat', 'analytics', 'announcements', 'sendNotification',
].map((moduleId) => ({ moduleId, enabled: true }));

const searchFlags = {
  profile_allow_view: true,
  emr_allow_view: false,
  consultation_allow_view: false,
  appointment_allow_view_records: false,
  inventory_allow_manage_requests: false,
  document_allow_view: false,
};

const stats = {
  pendingRequests: 0,
  todayAppointments: null,
  activeConsultations: null,
  lowStockItems: null,
  recentPatients: null,
  recentRequests: null,
  tomorrowAvailability: null,
};

function authenticatedToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  return `synthetic.${payload}.test`;
}

async function mockedStaff(page, options = {}) {
  const mutationRequests = [];
  const portalOrigin = new URL(test.info().project.use.baseURL).origin;
  page.on('console', (message) => {
    if (message.text().includes('[ErrorBoundary]')) console.error(message.text());
  });
  page.on('pageerror', (error) => console.error(error));
  await page.addInitScript(({ token, account, progress }) => {
    if (account && !localStorage.getItem('staff_refreshToken')) {
      localStorage.setItem('staff_accessToken', token);
      localStorage.setItem('staff_refreshToken', `${account}:fixture:synthetic`);
    }
    if (progress && !localStorage.getItem(`mds.staff.tutorial.v1.${account}`)) {
      localStorage.setItem(`mds.staff.tutorial.v1.${account}`, JSON.stringify(progress));
    }
  }, {
    token: authenticatedToken(),
    account: options.account === null ? null : options.account ?? 'test-staff',
    progress: options.progress,
  });

  await page.routeWebSocket('**/*', (socket) => socket.close());
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== portalOrigin) return route.abort();
    if (request.isNavigationRequest() || url.pathname.startsWith('/assets/')) return route.continue();
    if (['stylesheet', 'image', 'font', 'script'].includes(request.resourceType())) return route.continue();

    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname === '/staff/me/presence' && request.method() === 'POST') {
      return route.fulfill({ status: 204 });
    }
    // Analytics sends a read-only report query using POST.
    if (url.pathname === '/analytics/batch' && request.method() === 'POST') {
      return json({ success: true, results: {} });
    }
    const query = request.method() === 'POST' ? request.postDataJSON()?.query : null;
    if (request.method() !== 'GET' && (!query || /^\s*mutation\b/i.test(query))) {
      mutationRequests.push(url.pathname);
      return json({ ok: false }, 400);
    }
    if (url.pathname === '/staff/me/permissions') {
      const isAdmin = options.isAdmin ?? true;
      return options.active === false
        ? json({ message: 'Inactive staff' }, 403)
        : json({
          isAdmin,
          branch: 'Manila',
          modules: options.modules ?? permissions,
          searchPatientPermissions: { ...searchFlags, ...options.actionFlags },
          patientSearchBranches: ['Manila'],
          permissionBranches: { profile_allow_view: 'Manila' },
        });
    }
    if (url.pathname === '/staff/me/profile') {
      return json(options.profile ?? { name: 'Test Staff', firstName: 'Test', lastName: 'Staff', email: 'test@example.test', role: 'Nurse', branch: 'Manila', isActive: true });
    }
    if (url.pathname === '/analytics/export/types' && options.canExport === false) {
      return json({ message: 'Export permission required' }, 403);
    }
    if (url.pathname === '/analytics/queries') return json({ queries: [] });
    if (url.pathname === '/system-status/overview') return json({state:'Operational',healthy:4,total:4,affected:[],windows:[],seen:new Date()});
    if (url.pathname === '/system-status/environment') return json({items:[{name:'Patient API',state:'Current',settings:[{name:'Runtime',value:'Production',state:'Configured'}]}]});
    if (url.pathname === '/system-status/errors') return json({
      modules: ['EMR'], sources: ['Patient API'], items: [{
        reference: 'synthetic-group', source: 'Patient API', module: 'EMR', code: 'HTTP_FAILURE', count: 2, recovered: true,
      }],
    });
    if (url.pathname === '/system-status/services') return json({items:[{name:'Redis',state:'Degraded'}]});
    if (url.pathname === '/system-status/modules') return json({seen:new Date(),scheduled:true,items:[
      {name:'EMR',state:'Operational',requests:2,failures:0,rate:0,latency:15},
      {name:'Notifications',state:'Unknown'},
    ]});
    if (url.pathname === '/system-status/security') return json({items:[{source:'Staff API',severity:'Medium',title:'Non-production runtime'}]});
    if (url.pathname.startsWith('/system-status/')) return json({items:[]});
    if (url.pathname === '/schedules') return json({ schedules: [], catalog: {}, runs: [] });
    if (url.pathname.startsWith('/documents/service-catalogs/')) {
      const names = { departments: 'Facilities', positions: 'Coordinator' };
      const name = names[url.pathname.split('/').pop()];
      return json({ success: true, items: name ? [{ id: 1, name }] : [] });
    }
    if (url.pathname === '/dashboard') return json({ data: { getDashboardStats: stats } });
    if (url.pathname === '/rolemanagement/admin' && query?.includes('listAllSessions(')) {
      return json({ data: { listAllSessions: {
        sessions: [{ userId: '12', email: 'patient-session@example.test', numberOfSessions: 1, status: 'active' }],
        totalCount: 1,
      } } });
    }
    if (url.pathname === '/emr/medical' && query?.includes('getPatientBasicInfo')) {
      return json({ data: {
        getPatientBasicInfo: {
          id: request.postDataJSON().variables.userId, first_name: 'Sample', last_name: 'Patient',
          identifier: 'TEST-1', branch: 'Manila', profile_type: 'Student', sex: 'Male',
        },
      } });
    }
    if (url.pathname.startsWith('/settings/preferences')) return json({ ok: true, preferences: {} });
    return json(query ? { data: {} } : { ok: true, data: [] });
  });
  return mutationRequests;
}

const overlay = (page) => page.locator('dialog[data-tutorial-overlay]');
const title = (page) => overlay(page).locator('h2');

test('acknowledges an urgent Health Chat and sets an urgent-only suspension', async ({ page }) => {
  await mockedStaff(page);
  const patient = { id: 12, firstName: 'Sample', lastName: 'Patient' };
  const ticket = { id: '42', patientId: 12, patient, status: 'Open', urgent: true, urgencyRequested: true, purpose: 'Synthetic request' };
  let suspension;
  let canLift = false;
  const actions = [];
  await page.route('**/healthchat/medical', async route => {
    const { query, variables } = route.request().postDataJSON();
    let data;
    if (query.includes('getPatientConversations(')) {
      data = { getPatientConversations: { totalCount: 1, hasMore: false, conversations: [
        { patientId: 12, patient, latestTicket: ticket, tickets: [ticket], canOpenChat: true },
      ] } };
    } else if (query.includes('getTicket(')) {
      data = { getTicket: ticket };
    } else if (query.includes('chatRestrictions(')) {
      data = { chatRestrictions: suspension?.expiresAt ? [{ ...suspension, canLift }] : [] };
    } else if (query.includes('updateChatPriority(')) {
      expect(variables.chatId).toBe('42');
      actions.push(variables.action);
      expect(variables.reason).toBeUndefined();
      ticket.urgent = variables.action !== 'CLEAR';
      ticket.urgencyAcknowledgedAt = ticket.urgent ? new Date().toISOString() : null;
      data = { updateChatPriority: true };
    } else if (query.includes('setChatRestriction(')) {
      suspension = variables;
      data = { setChatRestriction: variables.expiresAt ? [{ ...variables, canLift: true }] : [] };
    } else {
      data = { getMessages: [], getPatientMessages: [], getPendingTickets: { chats: [], total: 0 } };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto('/health-chat');
  await skipStaffTutorials(page);
  await page.getByText('Urgent action needed', { exact: true }).click();
  const group = page.getByRole('group', { name: 'Ticket urgency' });
  const urgent = group.getByRole('button', { name: 'Urgent', exact: true });
  const normal = group.getByRole('button', { name: 'Not urgent' });
  await expect(page.getByText('Patient flagged urgent')).toBeVisible();
  await urgent.click();
  await expect(urgent).toHaveAttribute('aria-pressed', 'true');
  await normal.click();
  await expect(normal).toHaveAttribute('aria-pressed', 'true');
  await urgent.click();
  await expect(urgent).toHaveAttribute('aria-pressed', 'true');
  expect(actions).toEqual(['ACKNOWLEDGE', 'CLEAR', 'RAISE']);
  await page.getByRole('button', { name: 'View patient information' }).click();
  const access = page.getByRole('dialog', { name: 'Patient information' }).getByRole('button', { name: 'Manage chat access' });
  await access.click();
  const dialog = page.getByRole('dialog', { name: 'Manage Health Chat access' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(bounds.x + bounds.width / 2).toBeCloseTo(viewport.width / 2, 0);
  expect(bounds.y + bounds.height / 2).toBeCloseTo(viewport.height / 2, 0);
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await access.click();
  await dialog.getByLabel('Duration').selectOption('7');
  await dialog.getByLabel('Reason').fill('Synthetic test reason');
  await dialog.getByRole('button', { name: 'Save suspension' }).click();
  await expect(dialog).toBeHidden();
  expect(suspension).toMatchObject({ patientId: 12, scope: 'URGENT', reason: 'Synthetic test reason' });
  expect(Date.parse(suspension.expiresAt)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
  await access.click();
  await expect(dialog.getByText(/Only the staff member/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Lift suspension' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  canLift = true;
  await access.click();
  await dialog.getByLabel('Reason').fill('Reviewed');
  await dialog.getByRole('button', { name: 'Lift suspension' }).click();
  await expect(dialog).toBeHidden();
  expect(suspension).toMatchObject({ scope: 'URGENT', expiresAt: null, reason: 'Reviewed' });
});

async function drainTutorials(page) {
  for (let attempts = 0; attempts < 12; attempts++) {
    const shown = await overlay(page).waitFor({ state: 'visible', timeout: 650 })
      .then(() => true, () => false);
    if (!shown) return;
    const currentTitle = await title(page).textContent();
    await overlay(page).getByRole('button', { name: 'Skip this walkthrough' }).click();
    await expect(overlay(page).getByRole('heading', { name: currentTitle, exact: true })).toBeHidden();
  }
  throw new Error('Tutorial did not finish after 12 walkthroughs');
}

test('staff profile and settings menu match the account flows', async ({ page }) => {
  const mutations = await mockedStaff(page);
  await page.goto('/');
  await skipStaffTutorials(page);
  const menu = page.getByRole('button', { name: 'Profile menu' });
  await menu.click();
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Profile' });
  await expect(dialog.getByText('Test Staff')).toBeVisible();
  await expect(dialog.getByText('test@example.test')).toBeVisible();
  await expect(dialog.getByText('Nurse', { exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Portal Preferences' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change Password' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Two-Factor Auth' })).toBeVisible();
  await page.getByRole('button', { name: 'Login Activity' }).click();
  await expect(page.getByRole('dialog', { name: 'Login Activity' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Login Activity' }).getByRole('button', { name: 'Close' }).click();
  await menu.click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Change Password' }).click();
  await expect(page).toHaveURL(/section=security/);
  await expect(page.getByText('Account security', { exact: true })).toBeVisible();
  expect(mutations).toEqual([]);
});

test('welcomes active staff once, resumes steps, and replays only the selected workspace', async ({ page }) => {
  const mutations = await mockedStaff(page);
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Welcome to MDSystem');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(title(page)).toHaveText('Settings categories');
  await overlay(page).getByRole('button', { name: 'Next' }).click();
  await expect(title(page)).toHaveText('Notification Channels');
  await page.reload();
  await expect(title(page)).toHaveText('Notification Channels');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(overlay(page)).toBeHidden();

  const profile = page.getByRole('button', { name: 'Profile menu' });
  await profile.click();
  const replay = page.getByRole('button', { name: 'Show Tutorial' });
  await expect(replay).toBeVisible();
  await replay.click();
  await expect(title(page)).toHaveText('Settings categories');
  await expect(profile).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(profile).toBeFocused();
  expect(mutations).toEqual([]);
});

test('skip all persists across refresh and views while allowing manual replay and separate accounts', async ({ page }) => {
  const mutations = await mockedStaff(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Welcome to MDSystem');
  await skipStaffTutorials(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(overlay(page)).toBeHidden();
  await page.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect(page.locator('[data-tutorial-step="sound"]')).toBeVisible();
  await expect(overlay(page)).toBeHidden();

  await page.getByRole('button', { name: 'Profile menu' }).click();
  await page.getByRole('button', { name: 'Show Tutorial' }).click();
  await expect(title(page)).toHaveText('Settings categories');
  await overlay(page).getByRole('button', { name: 'Next', exact: true }).click();
  await expect(title(page)).toHaveText('Sound & Audio');
  await overlay(page).getByRole('button', { name: 'Skip all tutorials', exact: true }).click();
  await expect(overlay(page)).toBeHidden();
  await page.goto('/');
  await expect(page.locator('[data-tutorial-page="dashboard"]')).toBeVisible();
  await expect(overlay(page)).toBeHidden();
  await page.evaluate(() => localStorage.setItem('staff_refreshToken', 'another-staff:fixture:synthetic'));
  await page.reload();
  await expect(title(page)).toHaveText('Welcome to MDSystem');
  expect(mutations).toEqual([]);
});

test('skip all dismisses automatic tutorials in another tab for the same account', async ({ page, context }) => {
  await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Settings categories');
  const other = await context.newPage();
  await mockedStaff(other);
  await other.goto('/settings');
  await expect(title(other)).toHaveText('Settings categories');
  await overlay(other).getByRole('button', { name: 'Skip all tutorials', exact: true }).click();
  await expect(overlay(page)).toBeHidden();
  await page.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect(page.locator('[data-tutorial-step="sound"]')).toBeVisible();
  await expect(overlay(page)).toBeHidden();
});

test('starts a new account separately and suppresses the tour after access verification fails', async ({ page }) => {
  const options = { progress: ['welcome/start', 'settings/sound'], active: false };
  await mockedStaff(page, options);
  const denied = page.waitForResponse((res) => res.url().endsWith('/staff/me/permissions') && res.status() === 403);
  await page.goto('/settings');
  await denied;
  await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toBeVisible();
  await expect(overlay(page)).toBeHidden();
  await page.getByRole('button', { name: 'Profile menu' }).click();
  await expect(page.getByRole('button', { name: 'Show Tutorial' })).toHaveCount(0);
  options.active = true;
  await page.evaluate(() => localStorage.setItem('staff_refreshToken', 'another-staff:fixture:synthetic'));
  await page.reload();
  await expect(title(page)).toHaveText('Welcome to MDSystem');
});

test('opens a new walkthrough when a module is granted, after the route is allowed', async ({ page }) => {
  const options = {
    isAdmin: false,
    modules: permissions.filter(({ moduleId }) => moduleId !== 'pendingRequests'),
    progress: ['welcome/start', 'staff-sidebar/navigation', 'staff-top-bar/notifications',
      'staff-top-bar/profile', 'dashboard/summary', 'dashboard/quick-actions'],
  };
  await mockedStaff(page, options);
  await page.goto('/pending');
  await expect(page).toHaveURL('/');
  await expect(page.locator('[data-tutorial-page="pending"]')).toHaveCount(0);
  options.modules = permissions;
  await page.goto('/pending');
  await expect(title(page)).toHaveText('Request type');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();
});

test('groups system catalogs and follows the selected service walkthrough', async ({ page }) => {
  const options = { progress: ['welcome/start', 'roles/sections', 'roles/access', 'management-staff/add-staff'] };
  const mutations = await mockedStaff(page, options);
  await page.goto('/settings/roles');
  await page.getByRole('button', { name: 'System', exact: true }).click();

  const sections = page.getByRole('group', { name: 'Service management sections' });
  const catalogs = page.getByRole('group', { name: 'System catalog sections' });
  await expect(title(page)).toHaveText('Service management');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(title(page)).toHaveText('Document labels');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(sections.getByRole('button')).toHaveText(['System Catalog', 'System Schedules', 'System Status']);
  await expect(catalogs.getByRole('button')).toHaveText(['Document Catalog', 'Record Catalog', 'Student Catalog', 'Employee Catalog']);
  await expect(page.getByRole('region', { name: 'Document Catalog', exact: true })).toBeVisible();

  await catalogs.getByRole('button', { name: 'Student Catalog', exact: true }).click();
  await expect(title(page)).toHaveText('Search or add an entry');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('region', { name: 'Student Catalog', exact: true }).getByRole('heading', { name: 'School programs' })).toBeVisible();

  await catalogs.getByRole('button', { name: 'Employee Catalog', exact: true }).click();
  await expect(title(page)).toHaveText('Choose a catalog');
  await overlay(page).getByRole('button', { name: 'Next' }).click();
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  const employees = page.getByRole('region', { name: 'Employee Catalog', exact: true });
  await expect(employees.getByRole('button', { name: /Facilities/ })).toBeVisible();
  await employees.getByRole('combobox', { name: 'Catalog' }).selectOption('positions');
  await expect(employees.getByRole('button', { name: /Coordinator/ })).toBeVisible();
  await expect(employees.getByRole('combobox', { name: 'Validity' })).toHaveCount(0);

  await sections.getByRole('button', { name: 'System Schedules', exact: true }).click();
  await expect(page.getByRole('region', { name: 'System Schedules', exact: true })).toBeVisible();
  await expect(catalogs).toHaveCount(0);
  await sections.getByRole('button', { name: 'System Catalog', exact: true }).click();
  await expect(employees).toBeVisible();

  await catalogs.getByRole('button', { name: 'Record Catalog', exact: true }).click();
  await expect(title(page)).toHaveText('Choose a catalog');
  await overlay(page).getByRole('button', { name: 'Next' }).click();
  await expect(title(page)).toHaveText('Search or add an entry');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await page.reload();
  await expect(catalogs.getByRole('button', { name: 'Record Catalog', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const records = page.getByRole('region', { name: 'Record Catalog', exact: true });
  await expect(records.getByRole('heading', { name: 'Record catalogs' })).toBeVisible();
  await expect(records.getByRole('option', { name: 'Departments', exact: true })).toHaveCount(0);
  await expect(records.getByRole('option', { name: 'Positions', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Profile menu' }).click();
  await page.getByRole('button', { name: 'Show Tutorial' }).click();
  await expect(title(page)).toHaveText('Management workspaces');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(title(page)).toHaveText('Service management');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(title(page)).toHaveText('Choose a catalog');

  options.isAdmin = false;
  await page.reload();
  await expect(page).toHaveURL('/');
  await expect(sections).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test('System Status shows grouped encounters, health and security without writes', async ({page}) => {
  const mutations = await mockedStaff(page, {
    isAdmin: false,
    modules: [{moduleId:'management',enabled:true}],
    actionFlags: {system_status_allow_view:true,system_status_allow_errors:true,system_status_allow_security:true},
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  const sections = page.getByRole('group', {name:'System status sections'});
  await expect(sections.getByRole('button')).toHaveText(['Overview','Services & Integrations','Module Activity','Errors','Security']);
  await sections.getByRole('button',{name:'Services & Integrations'}).click();
  await page.getByRole('button',{name:/Redis/}).click();
  const details = page.getByRole('dialog',{name:'Redis'});
  await expect(details.getByText('Degraded',{exact:true})).toBeVisible();
  await details.getByRole('button',{name:'Close'}).click();
  await sections.getByRole('button',{name:'Module Activity'}).click();
  const table = page.getByRole('table');
  await table.getByRole('button',{name:'Operations'}).click();
  await expect(table.getByRole('columnheader',{name:'Operations'})).toHaveAttribute('aria-sort','ascending');
  await expect(table.locator('tbody tr').first()).toContainText('Notifications');
  await table.getByRole('button',{name:'Operations'}).click();
  await expect(table.getByRole('columnheader',{name:'Operations'})).toHaveAttribute('aria-sort','descending');
  await expect(table.locator('tbody tr').first()).toContainText('EMR');
  await table.getByRole('button',{name:'Operations'}).click();
  await expect(table.getByRole('columnheader',{name:'Operations'})).toHaveAttribute('aria-sort','none');
  await expect(table.locator('tbody tr').first()).toContainText('EMR');
  await sections.getByRole('button',{name:'Errors'}).click();
  await page.getByText('Recovered',{exact:true}).click();
  await expect(page.getByText(/synthetic-group/)).toBeVisible();
  await sections.getByRole('button',{name:'Security'}).click();
  await expect(page.getByText('Non-production runtime')).toBeVisible();
  expect(mutations).toEqual([]);
});

test('shows only service sections and catalog actions granted to the staff member', async ({ page }) => {
  const options = {
    isAdmin: false,
    modules: [{ moduleId: 'management', enabled: true }],
    actionFlags: { schedules_allow_view: true },
  };
  const mutations = await mockedStaff(page, options);
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  const sections = page.getByRole('group', { name: 'Service management sections' });
  await expect(sections.getByRole('button')).toHaveText(['System Schedules']);

  options.actionFlags = { system_status_allow_view: true };
  await page.reload();
  await expect(sections.getByRole('button')).toHaveText(['System Status']);
  const status = page.getByRole('group', { name: 'System status sections' });
  await expect(status.getByRole('button')).toHaveText(['Overview','Services & Integrations','Module Activity']);
  await expect(page.getByText('4 / 4 healthy')).toBeVisible();
  options.actionFlags.system_status_allow_environment = true;
  await page.reload();
  await status.getByRole('button', {name:'Environment'}).click();
  await expect(page.getByText('Production',{exact:true})).toBeVisible();
  options.actionFlags = { catalogs_allow_view: true };
  await page.reload();
  await expect(sections.getByRole('button')).toHaveText(['System Catalog']);
  const catalogs = page.getByRole('group', { name: 'System catalog sections' });
  await expect(catalogs.getByRole('button')).toHaveText(['Record Catalog', 'Employee Catalog']);
  await catalogs.getByRole('button', { name: 'Employee Catalog', exact: true }).click();
  const employeeCatalog = page.getByRole('region', { name: 'Employee Catalog', exact: true });
  await employeeCatalog.getByRole('button', { name: /Facilities/ }).click();
  await expect(employeeCatalog.getByRole('button', { name: /Add entry|Save name|Delete/ })).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test('opens permission help from a read-only role and expands catalog permission groups', async ({ page }) => {
  const mutations = await mockedStaff(page);
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'Role Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Patient Records', exact: true }).click();
  await page.getByRole('button', { name: 'Personal Records', exact: true }).click();

  const permission = page.getByRole('button', { name: 'Edit personal details', exact: true });
  await expect(page.getByRole('switch', { name: 'Edit personal details' })).toBeDisabled();
  await permission.click();
  const manual = page.getByRole('dialog', { name: 'Edit personal details' });
  await expect(manual.getByText('Update personal details', { exact: false })).toBeVisible();
  await expect(manual.getByText('View profiles and history', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(manual).toBeHidden();
  await expect(permission).toBeFocused();

  await page.getByRole('button', { name: 'System Management', exact: true }).click();
  await page.getByRole('button', { name: 'System Catalog', exact: true }).click();
  const documentCatalog = page.getByRole('button', { name: /^Document Catalog/ });
  const labelHelp = page.getByRole('button', { name: 'View reusable titles', exact: true });
  await expect(documentCatalog).toHaveAttribute('aria-expanded', 'false');
  await expect(labelHelp).toHaveCount(0);
  await documentCatalog.click();
  await labelHelp.click();
  await expect(page.getByRole('dialog', { name: 'View reusable titles' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(labelHelp).toBeFocused();
  expect(mutations).toEqual([]);
});

test('runs immediate and future copies and filters execution history by trigger', async ({ page }) => {
  await mockedStaff(page);
  const catalog = { chat: 'Expire inactive chats', expiry: 'Check medicine expiry', cleanup: 'Clean up files' };
  const schedules = [
    { job: 'chat', pattern: '*/15 * * * *' },
    { job: 'expiry', stock_event: true },
    { job: 'cleanup', pattern: null },
  ].map(row => ({ ...row, enabled: true, version: 1 }));
  const runRequests = [];
  await page.route('**/schedules/*/run', async route => {
    runRequests.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 200, json: {} });
  });
  await page.route(/\/schedules(?:\?|$)/, async route => {
    const query = new URL(route.request().url()).searchParams;
    const runs = [
      { id: 1, job: 'chat', source: 'Manual', type: 'manual' },
      { id: 2, job: 'chat', source: 'Timer', type: 'timer' },
      { id: 3, job: 'expiry', source: 'Stock change', type: 'event' },
    ].filter(run => (!query.has('trigger') || run.type === query.get('trigger'))
      && (!query.has('job') || run.job === query.get('job')));
    await route.fulfill({ json: { catalog, schedules, runs } });
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();

  const views = page.getByRole('group', { name: 'Schedule views' });
  await expect(page.getByRole('heading', { name: catalog.chat })).toBeVisible();
  await page.getByRole('article', { name: catalog.chat }).getByText('Run now').click();
  await page.locator('form').getByText('Run now').click();
  await expect(views.getByRole('button', { name: /Scheduled Jobs/ })).toBeVisible();
  await expect(page.getByText('Add schedule', { exact: true })).toHaveCount(0);
  await views.getByRole('button', { name: /Time-based schedules/ }).click();
  await page.getByRole('article', { name: catalog.expiry }).getByText('Run now').click();
  await page.getByRole('combobox', { name: 'When', exact: true }).selectOption('later');
  await page.getByLabel('Run date and time (Manila)').fill('2090-08-01T09:30');
  await page.getByRole('button', { name: 'Schedule job', exact: true }).click();
  await expect.poll(() => runRequests.length).toBe(2);
  expect(runRequests).toEqual(['/schedules/chat/run', '/schedules/expiry/run']);

  await views.getByRole('button', { name: 'Execution history' }).click();
  const filter = page.getByRole('combobox', { name: 'Run trigger' });
  for (const [trigger, label] of [['manual', 'Manual run'], ['timer', 'Scheduled time'], ['event', 'Stock change']]) {
    await filter.selectOption(trigger);
    await expect(page.getByRole('cell', { name: label, exact: true })).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(2);
  }
  await page.getByRole('combobox', { name: 'Task', exact: true }).selectOption('chat');
  await expect(page.getByText('No executions match these filters.')).toBeVisible();
});

test('highlights the single heading for each patient management section', async ({ page }) => {
  const mutations = await mockedStaff(page, {
    progress: ['welcome/start', 'roles/sections', 'roles/access', 'management-staff/add-staff'],
  });
  await page.goto('/settings/roles');
  await page.getByRole('button', { name: 'Patients', exact: true }).click();

  const sections = page.getByRole('group', { name: 'Patient management sections' });
  await expect(sections.getByRole('button', { name: 'Patient Operations' })).toHaveCount(0);
  const content = page.locator('[data-tutorial-view="management-users"]');
  for (const [tab, heading, step] of [
    ['Patient Accounts', 'Patient accounts', 'patients'],
    ['Current Sessions', 'Current sessions', 'sessions'],
  ]) {
    if (tab !== 'Patient Accounts') await sections.getByRole('button', { name: tab, exact: true }).click();
    await expect(title(page)).toHaveText(heading);
    await expect(content.getByRole('heading', { name: heading, exact: true, includeHidden: true })).toHaveCount(1);
    await expect(content.locator(`h2[data-tutorial-step="${step}"]`)).toHaveText(heading);
    await overlay(page).getByRole('button', { name: 'Finish' }).click();
    await expect(page.getByRole('region', { name: tab, exact: true })).toBeVisible();
    if (tab === 'Current Sessions') {
      await expect(content.getByRole('cell', { name: 'patient-session@example.test' })).toBeVisible();
    }
  }
  expect(mutations).toEqual([]);
});

test('reviews one-time account operations in time-based schedules', async ({ page }) => {
  await mockedStaff(page);
  const saved = [];
  const accountOperations = { 'semester-inactivation': 'Semester Inactivation', 'account-deletion': 'Account Deletion' };
  await page.route(/\/schedules(?:\?|$)/, route => route.fulfill({
    json: { catalog: { chat: 'Expire inactive chats' }, schedules: [{ job: 'chat', pattern: '*/5 * * * *' }, ...Object.keys(accountOperations).map(job => ({ job, account_operation: job, version: 1, enabled: false }))], accountOperations, classifications: {
      'semester-inactivation': { category: 'Administrative', mode: 'once' },
      'account-deletion': { category: 'Administrative', mode: 'both' },
    }, runs: [] },
  }));
  await page.route('**/schedules/accounts/preview/semester-inactivation', route => route.fulfill({
    json: { scopedCount: 4, willUpdateCount: 3 },
  }));
  await page.route(/\/schedules\/accounts\/candidates(?:\?|$)/, route => route.fulfill({
    json: { patients: [{ id: 21, name: 'Synthetic Patient', email: 'patient@example.test', status: 'Inactive' }], total: 1 },
  }));
  await page.route('**/schedules/accounts/preview/account-deletion', route => route.fulfill({
    json: { selected: 1, eligible: 1 },
  }));
  await page.route('**/schedules/accounts', async route => {
    saved.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { job: 'account:fixture' } });
  });

  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();
  await page.getByRole('button', { name: 'One-time jobs', exact: true }).click();
  await page.getByLabel('One-time action').selectOption('semester-inactivation');
  await page.getByRole('button', { name: 'New job' }).click();
  await page.getByRole('combobox', { name: 'When', exact: true }).selectOption('later');
  await page.getByLabel('Run date and time (Manila)').fill('2090-08-01T09:30');
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption('QuezonCity');
  await page.getByRole('button', { name: 'Review schedule' }).click();
  await expect(page.getByText('3 of 4 matching accounts', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Schedule inactivation' }).click();
  await page.getByLabel('One-time action').selectOption('account-deletion');
  await page.getByRole('button', { name: 'New job' }).click();
  await page.getByRole('combobox', { name: 'When', exact: true }).selectOption('later');
  await page.getByLabel('Run date and time (Manila)').fill('2090-08-02T09:30');
  await page.getByRole('checkbox', { name: /Synthetic Patient/ }).check();
  await page.getByRole('button', { name: 'Review schedule' }).click();
  await expect(page.getByText('1 of 1 selected patients are eligible today', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Schedule permanent deletion' }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved).toEqual([
    { operation: 'semester-inactivation', config: { branch: 'QuezonCity', department: null, identities: ['Student', 'Employee'] }, runAt: '2090-08-01T09:30' },
    { operation: 'account-deletion', config: { ids: [21] }, runAt: '2090-08-02T09:30' },
  ]);
});

test('edits a system timer using readable repeat controls', async ({ page }) => {
  await mockedStaff(page);
  const saved = [];
  await page.route(/\/schedules(?:\?|$)/, route => route.fulfill({
    json: { catalog: { chat: 'Expire inactive chats' }, schedules: [{ job: 'chat', pattern: '15 * * * *', enabled: true, version: 1 }], runs: [] },
  }));
  await page.route(/\/schedules\/chat(?:\/toggle)?$/, async route => {
    saved.push(route.request().postDataJSON());
    await route.fulfill({ json: { success: true } });
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();
  await expect(page.getByText('Every hour at minute 15')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Repeat').selectOption('weekly');
  await page.getByRole('combobox', { name: 'Day', exact: true }).selectOption('3');
  await page.getByLabel('Time (Manila)').fill('09:30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(saved[0].pattern).toBe('30 9 * * 3');
  const enabled = page.getByRole('switch', { name: 'Enable Expire inactive chats' });
  await expect(enabled).toHaveAttribute('aria-checked', 'true');
  await enabled.click();
  await expect.poll(() => saved[1]?.enabled).toBe(false);
});

test('introduces a newly permitted action and keeps Escape inside the dialog tour', async ({ page }) => {
  const options = {
    isAdmin: false,
    canExport: false,
    progress: ['welcome/start', 'analytics/category', 'analytics/filters', 'analytics-consultations-results/results'],
  };
  const mutations = await mockedStaff(page, options);
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
  await expect(title(page)).toHaveText('Report groups');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();

  options.canExport = true;
  await page.reload();
  await expect(title(page)).toHaveText('Export reports');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(title(page)).toHaveText('Report export');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Export Analytics' })).toBeVisible();

  options.canExport = false;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
  await expect(overlay(page)).toBeHidden();
  expect(mutations).toEqual([]);
});

test('uses the same walkthrough for different patient records', async ({ page }) => {
  await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/patient/test-patient');
  await expect(title(page)).toHaveText('Patient summary');
  await drainTutorials(page);
  await page.goto('/patient/another-patient');
  await expect(page.locator('[data-tutorial-page="patient"]')).toBeVisible();
  await expect(overlay(page)).toBeHidden();
});

test('replays the announcement editor as a modal and returns to the same form', async ({ page }) => {
  const mutations = await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/announcements');
  await expect(title(page)).toHaveText('Manage announcements');
  await page.keyboard.press('Escape');
  const open = page.getByRole('button', { name: 'New announcement', exact: true });
  const editor = page.getByRole('dialog', { name: 'New announcement', exact: true });
  await open.click();
  await expect(title(page)).toHaveText('Announcement title');
  await page.keyboard.press('Escape');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Profile menu' }).click();
  await page.getByRole('button', { name: 'Show Tutorial' }).click();
  await expect(title(page)).toHaveText('Manage announcements');
  await page.keyboard.press('Escape');
  await open.click();
  await expect(title(page)).toHaveText('Announcement title');
  await overlay(page).getByRole('button', { name: 'Next' }).click();
  await expect(title(page)).toHaveText('Announcement content');
  await page.keyboard.press('Escape');
  await editor.getByLabel('Title', { exact: true }).fill('Synthetic draft');
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('Synthetic draft');
  expect(mutations).toEqual([]);
});

test('the Notifications walkthrough preserves an unsent draft and only guides available audiences', async ({ page }) => {
  const mutations = await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/notifications');
  await expect(title(page)).toHaveText('Notification audience');
  await page.keyboard.press('Escape');
  const subject = page.locator('#notification-title');
  await subject.fill('Synthetic unsent notice');
  await page.getByRole('button', { name: 'Profile menu' }).click();
  await page.getByRole('button', { name: 'Show Tutorial' }).click();
  await expect(title(page)).toHaveText('Notification audience');
  await page.keyboard.press('Escape');
  await expect(subject).toHaveValue('Synthetic unsent notice');
  await page.getByRole('button', { name: 'Patients', exact: true }).click();
  await expect(title(page)).toHaveText('Patient recipients');
  expect(mutations).toEqual([]);
});

test('keeps the spotlight and card on screen in dark mode with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 744 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Settings categories');
  const card = overlay(page).locator('.staff-tutorial__card');
  const cutout = overlay(page).locator('.staff-tutorial__cutout');
  await expect(cutout).toHaveCSS('animation-name', 'none');
  for (const locator of [card, cutout]) {
    const rect = await locator.boundingBox();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(390);
    expect(rect.y + rect.height).toBeLessThanOrEqual(744);
  }
  await drainTutorials(page);
});

for (const [path, module] of [
  ['/', 'dashboard'], ['/search', 'search'], ['/patient/test-patient', 'patient'],
  ['/pending', 'pending'], ['/appointments', 'appointments'], ['/inventory', 'inventory'],
  ['/health-chat', 'health-chat'], ['/analytics', 'analytics'], ['/announcements', 'announcements'],
  ['/notifications', 'notifications'], ['/settings', 'settings'], ['/settings/roles', 'roles'],
]) {
  test(`${module} renders an actual staff walkthrough`, async ({ page }) => {
    await mockedStaff(page, { progress: ['welcome/start'], isAdmin: module !== 'search' });
    await page.goto(path);
    await expect(page.locator(`[data-tutorial-page="${module}"]`)).toBeVisible();
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).not.toBeEmpty();
  });
}

test('a successful HTML fallback cannot verify a staff account', async ({ page }) => {
  await mockedStaff(page);
  await page.route('**/staff/me/permissions', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: '<html><body>Staff portal</body></html>',
  }));
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Profile menu' }).click();
  await expect(page.getByRole('button', { name: 'Show Tutorial' })).toHaveCount(0);
  await expect(overlay(page)).toBeHidden();
});

test('resolves the visible patient tab when a previous patient remains mounted', async ({ page }) => {
  await mockedStaff(page, { progress: ['welcome/start', 'search/tabs'] });
  await page.addInitScript(() => {
    const tabs = ['first', 'second'].map((id) => ({
      id, patientId: id, patientName: 'Sample Patient', section: 'personal', label: 'Record',
    }));
    localStorage.setItem('mds_patient_tabs', JSON.stringify({ tabs, activeTabId: 'second' }));
  });
  await page.goto('/search');
  await expect(title(page)).toHaveText('Patient summary');
  await expect(page.locator('[data-tutorial-view="patient-record"]')).toHaveCount(2);
  await overlay(page).getByRole('button', { name: 'Next' }).click();
  await expect(title(page)).toHaveText('Patient record sections');
});

test('a repeated view introduces a control available only on its second panel', async ({ page }) => {
  await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Settings categories');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();

  // Model a second visible instance of the same workflow with an additional control.
  await page.locator('[data-tutorial-page="settings"]').evaluate((settings) => {
    const control = document.createElement('button');
    control.textContent = 'Panel preferences';
    control.dataset.tutorialView = settings.dataset.tutorialView;
    control.dataset.tutorialStep = 'panel-preferences';
    control.dataset.tutorialTitle = 'Panel preferences';
    control.dataset.tutorialDescription = 'Choose preferences for this panel.';
    settings.append(control);
  });
  await expect(title(page)).toHaveText('Panel preferences');
  await overlay(page).getByRole('button', { name: 'Finish' }).click();
  await expect(overlay(page)).toBeHidden();
});

test('a second tab acknowledges the open walkthrough for the same account', async ({ page, context }) => {
  await mockedStaff(page, { progress: ['welcome/start'] });
  await page.goto('/settings');
  await expect(title(page)).toHaveText('Settings categories');
  const other = await context.newPage();
  await mockedStaff(other, { progress: ['welcome/start'] });
  await other.goto('/settings');
  await expect(title(other)).toHaveText('Settings categories');
  await other.keyboard.press('Escape');
  await expect(overlay(page)).toBeHidden();
});

for (const theme of ['light', 'dark']) {
  test(`spotlight follows a layout shift and its title stays readable in ${theme} mode`, async ({ page }, testInfo) => {
    await page.setViewportSize(theme === 'light' ? { width: 1024, height: 768 } : { width: 375, height: 667 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockedStaff(page, { progress: ['welcome/start'] });
    await page.goto('/settings');
    await expect(title(page)).toHaveText('Settings categories');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Sound', exact: true }).click();
    await expect(title(page)).toHaveText('Sound & Audio');
    await page.evaluate((mode) => document.documentElement.classList.toggle('dark', mode === 'dark'), theme);
    await expect(title(page)).toHaveCSS('color', 'rgb(255, 255, 255)');
    const target = page.locator('[data-tutorial-step="sound"]');
    const hole = overlay(page).locator('.staff-tutorial__cutout');
    const before = await target.boundingBox();
    // Insert space above Settings to simulate a late-loading banner.
    await page.locator('[data-tutorial-page="settings"]').evaluate((element) => {
      element.style.paddingTop = '36px';
    });
    await expect.poll(async () => (await target.boundingBox()).y).toBeGreaterThan(before.y + 30);
    await expect(target.locator('select')).toBeVisible();
    await expect.poll(async () => {
      const [box, rect] = await Promise.all([hole.boundingBox(), target.boundingBox()]);
      return Math.abs(box.y - (rect.y - 5));
    }).toBeLessThan(1);
    const card = await overlay(page).locator('.staff-tutorial__card').boundingBox();
    const box = await hole.boundingBox();
    expect(card.y >= box.y + box.height || card.y + card.height <= box.y ||
      card.x >= box.x + box.width || card.x + card.width <= box.x).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('spotlight.png') });
  });
}

test('configures recurring account timers and an independent downtime window', async ({ page }) => {
  await mockedStaff(page);
  const accountOperations = { 'semester-inactivation': 'Semester Inactivation', 'account-deletion': 'Account Deletion' };
  const schedules = [
    { job: 'maintenance', enabled: false, version: 1 },
    { job: 'account-deletion', account_operation: 'account-deletion', enabled: false, version: 1 },
  ];
  const saved = [];
  await page.route(/\/schedules(?:\?|$)/, route => route.fulfill({
    json: { catalog: { maintenance: 'Downtime Maintenance' }, schedules, accountOperations, classifications: { maintenance: { category: 'Administrative', mode: 'once' }, 'account-deletion': { category: 'Administrative', mode: 'both' } }, runs: [] },
  }));
  await page.route('**/schedules/accounts/preview/account-deletion', route => route.fulfill({
    json: { eligible: 2 },
  }));
  await page.route(/\/schedules\/(accounts\/account-deletion|maintenance\/run)$/, async route => {
    saved.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();
  await page.getByRole('switch', { name: 'Enable Delete inactive accounts' }).click();
  await page.getByLabel('Repeat').selectOption('weekly');
  await page.getByRole('button', { name: 'Review schedule' }).click();
  await page.getByRole('button', { name: 'Schedule permanent deletion' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ enabled: true, operation: 'account-deletion', pattern: expect.any(String) });
  await page.getByRole('button', { name: 'One-time jobs', exact: true }).click();
  await page.getByLabel('One-time action').selectOption('maintenance');
  await page.getByRole('button', { name: 'New job' }).click();
  await page.getByRole('combobox', { name: 'When', exact: true }).selectOption('later');
  await page.getByLabel('Run date and time (Manila)').fill('2090-08-01T09:30');
  await page.getByLabel('End date and time (Manila)').fill('2090-08-01T11:00');
  await page.getByRole('button', { name: 'Schedule job', exact: true }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toEqual({ version: 1, runAt: '2090-08-01T09:30', endsAt: '2090-08-01T11:00' });
});

test('explains timers and edits and deletes only scheduled copies', async ({ page }) => {
  await mockedStaff(page);
  const requests = [];
  const schedules = [
    { job: 'chat', version: 1, enabled: true, pattern: '*/5 * * * *' },
    { job: 'chat:fixture', source_job: 'chat', version: 2, enabled: false, run_at: '2090-10-01T04:00:00Z' },
  ];
  await page.route(/\/schedules(?:\?|$)/, route => route.fulfill({
    json: { catalog: { chat: 'Expire inactive chats' }, schedules, runs: [] },
  }));
  await page.route('**/schedules/chat:fixture', async route => {
    requests.push([route.request().method(), route.request().postDataJSON()]);
    await route.fulfill({ json: {} });
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();
  const card = page.getByRole('article', { name: 'Expire inactive chats' });
  await card.getByRole('heading').click();
  await expect(card.getByText('How it works')).toBeVisible();
  await expect(card.getByText('Delete')).toHaveCount(0);
  await page.getByRole('button', { name: /Scheduled Jobs/ }).click();
  await expect(card.getByText('History')).toHaveCount(0);
  await card.getByText('Edit').click();
  const time = page.getByLabel('Run date and time (Manila)');
  await expect(time).toHaveValue('2090-10-01T12:00');
  await time.fill('2090-11-01T12:00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toEqual(['PUT', expect.objectContaining({ runAt: '2090-11-01T12:00' })]);
  page.once('dialog', dialog => dialog.accept());
  await card.getByText('Delete').click();
  await expect.poll(() => requests[1]).toEqual(['DELETE', { version: 2 }]);
});

test('schedule dialog keeps the selected card in place and restores keyboard focus', async ({ page }) => {
  await mockedStaff(page);
  const schedules = Array.from({ length: 18 }, (_, index) => ({
    job: 'timer' + index, pattern: '0 6 * * 1', enabled: true, version: 1,
  }));
  const catalog = Object.fromEntries(schedules.map(({ job }) => [job, 'Test ' + job]));
  await page.route(/\/schedules(?:\?|$)/, route => route.fulfill({ json: { catalog, schedules, runs: [] } }));
  await page.route('**/schedules/timer17', route => route.fulfill({ json: {} }));
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await page.getByRole('button', { name: 'System Schedules', exact: true }).click();
  const edit = page.getByRole('article', { name: 'Test timer17' }).getByText('Edit', { exact: true });
  const dialog = page.getByRole('dialog', { name: 'Test timer17' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 640 });
    await edit.scrollIntoViewIfNeeded();
    await edit.focus();
    const before = await edit.boundingBox();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Repeat')).toBeInViewport();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width === 390) await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    else await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(edit).toBeFocused();
    expect((await edit.boundingBox()).y).toBeCloseTo(before.y, 0);
  }
});

test('filters and pages execution history', async ({ page }) => {
  await mockedStaff(page);
  await page.route(/\/schedules(?:\?|$)/, async route => {
    const q = new URL(route.request().url()).searchParams;
    const older = q.has('before');
    const detail = [q.get('status'), q.get('from'), q.get('to'), q.get('limit'), q.get('before')].filter(Boolean).join('/');
    await route.fulfill({ json: { catalog: { chat: 'Chats' }, schedules: [], hasMore: !older,
      runs: [{ id: older ? 2 : 3, job: 'chat', source: 'Timer', status: 'Failed', detail }] } });
  });
  await page.goto('/settings/roles');
  await skipStaffTutorials(page);
  for (const name of ['System','System Schedules','Execution history'])
    await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('combobox', { name: 'Outcome' }).selectOption('Failed');
  await page.getByLabel('From', { exact: true }).fill('2026-01-01');
  await page.getByLabel('Through', { exact: true }).fill('2026-01-31');
  await page.getByRole('combobox', { name: 'Rows per page' }).selectOption('25');
  const nav = page.getByRole('navigation', { name: 'Execution pages' });
  await nav.getByText('Next').click();
  await expect(page.getByText('Failed/2026-01-01/2026-01-31/25/3')).toBeVisible();
  await expect(nav.getByText('Next')).toBeDisabled();
  await nav.getByText('Previous').click();
  await page.getByText('Clear filters').click();
  await expect(nav.getByText('Page 1')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Outcome' })).toHaveValue('');
});
