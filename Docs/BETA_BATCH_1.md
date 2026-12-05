# Beta test batch 1 · #636

### 1. Authentication and email

- [x] **1.1** Make Sign In and Create Account prominent and easy to tap. (report 2)
- [x] **1.2** Support pasting and autofilling a complete verification code in one action. (reports 6, 22)
- [ ] **1.3** Format OTP emails so supported mail clients can recognize and offer to copy the code. Text and HTML delivery implemented. Device mail-client recognition remains to be checked. (report 26)
- [x] **1.4** Fix Forgot Password send and resend so each request supplies the required verification. (report 28)

### 2. Patient EMR intake and updates

- [x] **2.1** Allow an explicit N/A response when no medical history option applies. (report 1)
- [x] **2.2** Accept an omitted province and optional history dates, including COVID dates, throughout submission and readback. (report 3)
- [x] **2.3** Mark required fields with a red asterisk and optional fields with a muted “Optional” label clear of entered values. (report 4)
- [x] **2.4** Start Medical History and Background sections collapsed on mobile in initial and update forms. (report 11)
- [x] **2.5** On invalid submission, open the relevant step and section, bring the field into view, and highlight it in initial, both, medical-only, and dental-only forms. (report 12)
- [x] **2.6** Keep date inputs visible and usable on mobile web, including Dental Procedure. (report 13)
- [x] **2.7** Block overlapping active updates. Both blocks either single scope. Each single scope blocks Both and permits the opposite single scope. (report 14)

### 3. Patient navigation and browser support

- [ ] **3.1** Keep dashboard navigation, headers, and bottom controls visible as mobile browser toolbars change size. The Chrome, WebKit, and Firefox regression suite passed after the short-viewport Health Chat fix. Physical-device toolbar and keyboard checks in Safari, Chrome, Brave, and Edge remain open. (reports 5, 23, 25, 29)
- [x] **3.2** Support pull-to-refresh across patient web modules and remove the Documents reload button. (report 15)
- [x] **3.3** Put important appointment information at the top on desktop and mobile. (report 8)
- [x] **3.4** Keep the Health Chat header visible, put New Chat above history, and allow history to scroll within its own area on desktop and mobile. (reports 9, 24, 27)

### 4. Medicine requests and dispensing

- [x] **4.1** Limit each patient medicine request to one branch, including Manila campus selections and QC. (report 7)
- [x] **4.2** Record and display the actual quantity dispensed for each medicine, including quantities greater than one. (report 20, #633)

### 5. Staff patient records

- [x] **5.1** Show the recorded left and right grades separately for eyeglasses and contact lenses, including when both are present. (report 19, #634)
- [x] **5.2** Remove the visual-acuity Notes field from Search Patient and keep raw grade metadata out of Record Review. (report 21, #635)

### 6. File uploads

- [x] **6.1** Enforce a 5 MiB limit per file or image from one configurable source across web upload entry points. Keep the setting in code for this batch. (report 10)

### Verification and rollout

- On product commit `1c428b9b`, `npm run test:coverage -- --silent` passed 2,657 tests across 294 suites using Node 22.23.5. Jest skipped 20 tests. `npm run build` passed for both web portals. The Chromium auth smoke suite passed six cases covering both landing actions at three widths and a full pasted verification code. The staff tutorial suite passed 30 cases. Focused browser checks covered all four vision grades and the distinction between month-only and exact dental procedure dates in patient and staff review.
- `npx playwright test --project=smoke --reporter=list --workers=2` passed all 11 Chromium checks. Five cases submitted invalid restored drafts at phone width through the Student and Employee initial forms and the Both, Medical, and Dental update forms. Each returned to the appropriate step, focused and highlighted the first invalid field, and sent no GraphQL mutation. The Medical and Dental cases also checked that the affected accordion opened.
- Local Chrome checked viewport resizing, appointment information order, a single pull refreshing both Documents lists, and independently scrolling chat history below New Chat.
- A disposable PostgreSQL 17.12 instance passed all nine concurrent update scope pairs and a 20-request burst with a four-connection pool. It also passed exact-ID submission, revision and cancellation, ambiguity handling, older single-target calls, and staff event checks.
- A separate disposable PostgreSQL instance verified Arlegui, Casal, and Quezon City submission and staff readback, including rejection of stock held only at a different clinic. It verified one unit issued from one batch and three units issued across two batches on separate requests. Patient history, staff history, stock, prescription transaction, and emitted event payload agreed after each commit.
- The multipart endpoint accepted a 5,242,880-byte file and rejected a 5,242,881-byte file before staging it.
- `npm run test:e2e:lifecycle:mocked -- --reporter=list` reported 42 passes and 18 failures. All 18 failing cases also failed on product baseline `872e4305`. The archived comparison used the corrected JSX transform and oral-appliance exports in the synthetic patient harness so the baseline could reach its browser assertions.
- The follow-up mocked lifecycle run passed 46 tests and failed 14 staff-record tests. Eleven assertions expected allergy details inside the chip where Review displays them in a notes row. Two Pending Requests tests missed the expected review control or update row. One dental review test found the appliance's saved Date Issued missing from the UI.
- The follow-up staff tutorial run passed all 30 cases. Lifecycle, staff-record, and custom-choice diagnostics passed all 66 checks. The mobile viewport suite passed on Chrome, WebKit, and Firefox after the composer and Send button fix included in `e7e49083`.
- The live lifecycle run stopped in preflight because this checkout lacked `.env.e2e` and QA portal URLs. All 12 workflow scenarios were left unrun.
- `npm run test:e2e:core` and `npm run test:e2e:full` both stopped at preflight because this checkout has no `e2e.private.env` for the disposable Compose stack. This host also lacks Docker.
- For initialized databases, apply `20261205_emr_history_na.psql`, `20261205_emr_dental_procedure_month.psql`, and `20261205_medicine_request_transaction.psql` from `schemas/migrations` before starting the updated backend. Fresh Compose initialization applies them automatically.

### For Consideration

1. **Patient notifications · report 16.** The current browser keeps up to 50 notices for the signed-in session. Account-scoped server history would restore notices across devices and could expire entries automatically. At an illustrative 10,000 accounts receiving 10 notices per month, 90 days at 2 KiB per notice would use about 0.57 GiB of payload before indexes and backups. Email-only delivery would avoid a new in-app history table and leave patients dependent on inbox delivery and their notification preferences. For shared devices, restore history only after sign-in and keep it scoped to the current account.
2. **Appointment history · report 17.** Low priority. A read-only student list could show appointment date, clinic, service, and final status from the student's own records. Decide which terminal states to include and whether cancellation or rejection notes are appropriate. The patient portal currently reads its latest appointment, while the staff API already paginates a patient's appointment records.
3. **iPhone 15 initial record submission · report 18.** The solo investigation was interrupted by a usage limit. The baseline sends a staff event when cleaning up an unsubmitted ticket. Draft cleanup now skips that event, and required photos stage before any review record is created. Synthetic tests rejected a photo, verified that no record mutation ran, and verified one completed submission on retry. The device-specific delay, HTTP response, and any restored-draft corruption still need reproduction on an iPhone 15.
