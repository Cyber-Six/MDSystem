# Reproduce and test a defect

## Build an isolated working copy

Use the affected revision, a separate working directory and synthetic configuration. Record the Node and npm versions. The CI workflow uses Node 22. From the repository root run `npm ci` in the clean copy. Its postinstall hook handles Backend dependencies. For mobile also run `npm ci --prefix mds-mobile`.

Check that the configured API destinations and provider accounts are isolated before launching clients. Local browser suites can read E2E settings from the environment. Never direct a registration, decision or cleanup scenario at an unverified target.

## Trace the failing behavior

1. Write the smallest failing case. Include the portal, role, assignment, starting state, action and expected readback. Use a synthetic fixture, including a legacy record if relevant.
2. Follow the screen to its service, shared core, Express mount, authorization, resolver and database operation. Check both server entry points. Look for client assumptions about status, null fields and error responses.
3. For a shared change, inspect patient web, staff web and mobile. Test a denied action, stale update and interrupted response. Verify the receiving screen, notifications and generated files.
4. Add a regression check. Run `npm test -- --silent` for the root Jest projects and `npm run build:assets` for both web bundles. Use `npm run test:coverage` when checking coverage gates. Record failures and skipped tests separately.

## Before submitting a fix

Review `git diff --check`, inspect the change set for sensitive data, update the relevant guides and run `node scripts/check-docs.cjs`. Record what was reproduced and which checks need real services or devices. A passing local test does not authorize a deployment.

See [Jest](../testing/jest.md), [browser suites](../testing/playwright-e2e.md) and [local verification results](../turnover/issues.md).

## Screen guide · Check a fix in isolation

![Clean copy after dependency setup](../assets/screenshots/maintainer/annotated/test-build.png)

1 Run the root tests. 2 Build both portals. 3 Check the diff. 4 Verify documentation links. Record failures, skips and any checks that still need a device or service.
