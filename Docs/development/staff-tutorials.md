# Staff portal tutorials

The staff portal shows a welcome once after the signed-in account passes its staff permission check. Each new page, tab, or dialog then introduces its own controls. The profile menu’s **Show Tutorial** action replays the current module and the views staff open during that visit.

The browser stores acknowledged step IDs per staff account and site origin. A different browser or cleared site data starts fresh. Tutorial progress uses browser storage exclusively. The tour opens after the existing access checks and can highlight only controls rendered by the feature.

**Skip this walkthrough** dismisses the current guide. **Skip all tutorials** disables automatic guides for that account in the current browser, including after refresh and across tabs. The profile menu’s **Show Tutorial** action still replays the current module without re-enabling automatic guides. This preference is stored alongside step progress as `tutorial/skip-all`.

When updating a staff module with Codex, use the [staff-tutorial skill](../../.agents/skills/staff-tutorial/SKILL.md) to locate its walkthrough and choose the relevant regression checks.

## Add or move a step

Keep tutorial copy in the feature that owns the control. Add a stable anchor to an existing HTML element and put it inside a named view.

```jsx
import { tutorialStep } from '../../tutorial/tutorial-steps';

function QueueFilters({ value, onChange }) {
  return (
    <section data-tutorial-view="queue-filters">
      <label>
        Clinic location
        <select
          {...tutorialStep(
            'location',
            'Clinic location',
            'Choose a location to narrow the queue to the clinic you are reviewing.',
          )}
          value={value}
          onChange={onChange}
        >
          {/* Render the allowed clinic options. */}
        </select>
      </label>
    </section>
  );
}
```

- Declare a page’s route scope using `data-tutorial-page`. Use `data-tutorial-view` for each page, tab, panel, and dialog that has its own walkthrough. Keep view and step IDs stable across style, text, and layout changes. Use the same IDs for different instances of the same workflow.
- Steps run in DOM order within their view. Choose a label, field, filter row, or other stable control rect. Mount anchors within the feature’s existing permission, data-ready, and branch conditions so hidden controls remain eligible if they become available later.
- Move an anchor along with its control when changing the markup. Keep the view and step ID pair when the same action moves to a new component. If the action is retired, remove its anchor. Give a genuinely new action a new ID so staff who have already used the module can discover it.
- Mark a custom blocking dialog with `data-tutorial-dialog` and put the steps inside its named view. The engine also recognizes open native dialogs and elements marked `aria-modal="true"`. A blocking dialog without steps pauses the walkthrough underneath it.
- Describe the control and what staff should check before using it. Tutorial buttons only advance or dismiss the overlay. Keep business actions in the feature’s usual handlers.

## Review after a frontend change

- Confirm that the page and each changed tab or dialog still has a stable anchor. Check an account that lacks the relevant permission, an account that gains it, and a view with no records.
- Open the changed view and confirm that the spotlight surrounds the expected control. Check the card on a narrow viewport, keyboard and Escape behavior, focus restoration, and reduced motion.
- Confirm that replay starts from the current module, follows its tabs or dialogs, and ends when you leave it. Verify that entered form values survive the walkthrough.

Run the staff tests and build, then run the isolated browser suite against the staff build. The browser suite uses synthetic local accounts and intercepts API requests.

```sh
npm run test:staff
npm run build:staff
npx playwright test --config e2e/staff-tutorial/playwright.config.js
```

| Workspace | Walkthrough surfaces |
| --- | --- |
| Dashboard | Navigation, profile menu, notifications bell, dashboard counts, patient search, and work queues |
| Search and Patient Record | Search results, record tabs and histories, consultations, and prescription dialogs |
| Record Requests | Request type, filters, results, and initial or update review |
| Appointments | Queue, scheduler, Patient Lookup, appointment details, and calendar changes |
| Inventory | Overview, items and batches, requests, stock changes, dispensing, and walk-in releases |
| Health Chat | Conversations, replies, transfers, and clinical side panels |
| Announcements | Create and edit dialogs, branch visibility, expiry, image preview, and removal |
| Notifications | Audience, individual and group recipients, composition, and preview |
| Analytics | Categories, filters, results, and export |
| Settings and Management | Notification, sound, security, and appearance tabs, staff activation, permission templates, patient accounts, and timed schedule categories |
