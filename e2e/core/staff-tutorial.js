const { expect } = require('@playwright/test');

// Each core flow signs in with a fresh staff browser context. Use the portal's
// opt-out so module and dialog walkthroughs stay dismissed after navigation.
async function skipStaffTutorials(page) {
  const tutorial = page.locator('dialog[data-tutorial-overlay]');
  await tutorial.getByRole('button', { name: 'Skip all tutorials', exact: true }).click();
  await expect(tutorial).toBeHidden();
}

module.exports = { skipStaffTutorials };
