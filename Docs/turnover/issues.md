# Issue and evidence register

Reviewed 26 December 2026 against working tree based on ad9c1dfc. These are local findings. No external ticket status, deployment or site approval was changed.

## Local verification

The [beta report](../archive/reports/beta-batch-1.md) is historical. The 26 December run passed all 80 mocked lifecycle browser checks. These checks use synthetic responses.

- A1 / Staff Accounts. Select an eligible employee, a role template and a branch. The [form](../../mds-staff/src/modules/role-management/components/staff-accounts.jsx) preserves input on failure and reloads the list after creation. The activation check verifies that Pending accounts need a role and an explicit Update Account confirmation. Resolver tests check rejected assignments and rollback.
- B1 / Patient web. Initial and update Program searches passed hover, keyboard and touch checks with the current theme colors.
- B2 / Staff web. Queue checks cover pagination, expired status, branch and scope filters, keyboard access to the selected ticket and narrow screens.
- B3 / Record review. Verify grouped notes against the named entry. Saved lifestyle details, zero values and the vision measurement date appear in review.
- B4 / Dental review. Check the appliance issue date, description and location against the submitted record.
- B5 / Mobile web. The login card renders in light and dark modes in a fresh Expo web export. NativeWind uses the class strategy required by ThemeContext.
- J1 / Jest. 360 suites passed, 6 skipped. 3,207 tests passed and 21 were skipped. Coverage was not measured. Schedule checks include invalid capacities and custom dates.
- Integration. Confirm transaction behavior on disposable PostgreSQL, branch permissions after login, notifications and device delivery during site testing.

## Reproduce

Run `npm test -- --silent`. For the browser checks, set E2E_PATIENT_URL and E2E_STAFF_URL to loopback ports 4173 and 4174 with HTTP, set E2E_CORE to 0 and run `npm run test:e2e:lifecycle:mocked -- --reporter=list --output=test-results/turnover-mocked`. Use a fresh output folder for retained evidence.

From `mds-mobile`, run `node node_modules/expo/bin/cli export --platform web --output-dir ../test-results/expo-web --clear`. From the project root run `node e2e/smoke/expo-web.cjs` to check the exported login view offline.

Continue with [site verification](site-verification.md).
