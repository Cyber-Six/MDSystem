# Beta test batch 1 · #636

### 1. Authentication and email

- [ ] **1.1** Make Sign In and Create Account prominent and easy to tap. (report 2)
- [ ] **1.2** Support pasting and autofilling a complete verification code in one action. (reports 6, 22)
- [ ] **1.3** Format OTP emails so supported mail clients can recognize and offer to copy the code. (report 26)
- [ ] **1.4** Fix Forgot Password send and resend so each request supplies the required verification. (report 28)

### 2. Patient EMR intake and updates

- [ ] **2.1** Allow an explicit N/A response when no medical history option applies. (report 1)
- [ ] **2.2** Accept an omitted province and optional history dates, including COVID dates, throughout submission and readback. (report 3)
- [ ] **2.3** Mark required fields with a red asterisk and optional fields with a muted “Optional” label clear of entered values. (report 4)
- [ ] **2.4** Start Medical History and Background sections collapsed on mobile in initial and update forms. (report 11)
- [ ] **2.5** On invalid submission, open the relevant step and section, bring the field into view, and highlight it in initial, both, medical-only, and dental-only forms. (report 12)
- [ ] **2.6** Keep date inputs visible and usable on mobile web, including Dental Procedure. (report 13)
- [ ] **2.7** Block overlapping active updates. Both blocks either single scope. Each single scope blocks Both and permits the opposite single scope. (report 14)

### 3. Patient navigation and browser support

- [ ] **3.1** Keep dashboard navigation, headers, and bottom controls visible as mobile browser toolbars change size. Check Safari, Chrome, Brave, and Edge. (reports 5, 23, 25, 29)
- [ ] **3.2** Support pull-to-refresh across patient web modules and remove the Documents reload button. (report 15)
- [ ] **3.3** Put important appointment information at the top on desktop and mobile. (report 8)
- [ ] **3.4** Keep the Health Chat header visible, put New Chat above history, and allow history to scroll within its own area on desktop and mobile. (reports 9, 24, 27)

### 4. Medicine requests and dispensing

- [ ] **4.1** Limit each patient medicine request to one branch, including Manila campus selections and QC. (report 7)
- [ ] **4.2** Record and display the actual quantity dispensed for each medicine, including quantities greater than one. (report 20, #633)

### 5. Staff patient records

- [ ] **5.1** Show the recorded left and right grades separately for eyeglasses and contact lenses, including when both are present. (report 19, #634)
- [ ] **5.2** Remove the visual-acuity Notes field from Search Patient and keep raw grade metadata out of Record Review. (report 21, #635)

### 6. File uploads

- [ ] **6.1** Enforce a 5 MB file (files and images) limit from one configurable source across web upload entry points. Keep the setting in code for this batch. (report 10)

### For Consideration

1. **Patient notifications** — Evaluate retaining notifications after logout, including storage cost and an email-only alternative. (report 16)
2. **Appointment history** — Consider exposing past appointments to students. Low priority. (report 17)
3. **iPhone 15 initial record submission** — Investigate the delay and HTTP 400 alongside an empty staff notification and Record Requests entry. Reproduce with synthetic data and trace both sides of the submission. Investigate on malformed syntax, invalid data, or corrupted browser data. Investigate as a core task in a solo chat session (report 18)
