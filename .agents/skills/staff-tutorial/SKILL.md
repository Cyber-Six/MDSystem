---
name: staff-tutorial
description: Maintain MDSystem’s staff portal spotlight walkthroughs when a staff module, permission gate, tab, or dialog changes. Use to add or move tutorial steps, diagnose missing or repeated tours, review overlay placement, or verify current-module replay.
---

# MDSystem staff tutorials

## Locate the feature

Start from the mounted route in `mds-staff/src/pages/Dashboard.jsx`. Trace its rendered components, route guard, granular permissions, branch conditions, and empty states. Search the owning feature for `tutorialStep(`, `data-tutorial-page`, and `data-tutorial-view`. The [maintainer guide](../../../Docs/development/staff-tutorials.md) includes a worked JSX example and coverage by workspace.

| Symptom or change | Inspect under `mds-staff/src` |
| --- | --- |
| Missing welcome, wrong account, or unexpected role access | `context/use-staff-account.js`, `context/permissions-context.jsx`, and the eligibility check in `tutorial/TutorialProvider.jsx` |
| Wrong page, hidden patient tab, or background control highlighted | `tutorial/tutorial-dom.js` and the feature’s page, view, and dialog boundaries |
| Replay, skip, refresh, or cross-tab progress behaves unexpectedly | `tutorial/TutorialProvider.jsx`, `tutorial/progress.js`, and the action in `components/layout/StaffTopBar.jsx` |
| Spotlight drifts or the card obscures a control | `tutorial/TutorialOverlay.jsx`, `tutorial/tutorial.css`, and the nearest scrolling or clipping ancestor |

## Preserve the user experience

- Show the welcome after the signed-in account receives its own successful staff permission response. First visits teach the visible module and the tabs and dialogs staff actually open. Reuse the UI’s access gates for route, branch, and action eligibility.
- Keep the exact menu label **Show Tutorial** between Theme and Logout. Close the menu before replay and return focus to its trigger. Replay covers the current module and each nested view opened during that visit. Leaving the module ends it.
- Keep progression in account-scoped browser storage. Reloading resumes unseen steps. Skip dismisses the current walkthrough. A newly granted capability gets its own step when it becomes available. Store stable guide IDs only. Tutorial behavior requires no database or backend preference writes.
- Preserve drafts, filters, selections, and workflow dialogs. Opening or advancing a tour must never send a notice, make a clinical decision, release stock, or submit a form.

## Edit feature-owned steps

1. Keep the page marker on the successfully rendered page and give each distinct view a stable ID. Put the step on a real, visible DOM element, inside the same conditions as the control. A step on a custom React component must reach the intended DOM element.
2. Give each action a stable step ID within its view. Keep the view/step pair when renaming or moving a control. Share IDs across instances of the same patient workflow. Use a new ID for an independently unlocked action. Write a short title and tell staff what to do or verify.
3. Check hidden tabs that stay mounted, lazy-loaded results, empty queues, and mobile controls. For a custom modal, mark its outer surface with `data-tutorial-dialog`. Add `data-tutorial-view` and steps for its walkthrough. Native open dialogs and visible `aria-modal="true"` surfaces also take precedence over the page. A blocking surface without a named view pauses background tours.
4. Choose a compact target such as the relevant filter row or field. Inspect the actual ring and card together in light and dark mode. Scroll and resize, and check that asynchronous content above the target does not displace the spotlight. Verify keyboard focus, Escape, Back, and reduced motion.
5. If a workflow can appear twice, open both instances. Shared steps should be acknowledged once. A control available only in the second instance should still receive its own spotlight there. The Playwright cases for retained patient tabs and repeated panels cover these situations.

## Maintain walkthroughs across layout changes

- When a module uses `ModuleHeader`, pass `tabsTutorial={tutorialStep(...)}` from that module. `ModuleHeader` forwards the anchor to the tab strip rendered by `SegmentedTabs`. A header without visible tabs has no tab-strip step. Anchor a separately permissioned button, such as Export, directly on the button.
- Settings mounts one category at a time. Existing settings controls keep their `settings/<step>` IDs when moving between tabs. Test a fresh account on Notifications, switch to Sound to measure a real control, and return to a learned category to check progress.
- The Announcements editor is a blocking dialog. Start module replay from the profile menu before opening the editor, then check that Escape dismisses its walkthrough and leaves the editor open. When adding a stacked preview, place its marked surface after its parent dialog in DOM order so the walkthrough targets the foreground.
- For conditional controls, exercise both branches. In Notifications, administrators can choose a staff or patient audience. Patient grouping appears on the patient side. Check that an unsent subject and message survive replay and that tutorial navigation issues no send request.

## Verify the change

Run `npm run build:staff` before `npx playwright test --config e2e/staff-tutorial/playwright.config.js`. The dedicated suite exercises the built staff portal on loopback with intercepted API requests and synthetic accounts. Its visual cases save screenshots to Playwright’s test output. Use `npm run test:staff` for unit and component regressions.

For an RBAC change, check a restricted account, a newly granted module or action, and revocation. For a nested view, open and dismiss it through the actual application, replay the module, and confirm focus returns to the original workflow. For a progress change, check refresh, two account identities, and two tabs for one identity. Report the checks run and distinguish baseline failures from regressions in the changed code.
