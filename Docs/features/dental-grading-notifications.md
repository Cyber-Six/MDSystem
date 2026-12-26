# Dental grading notifications

When staff create or update a dental record, the [staff EMR mutations](../../Backend/routes/staff/emr/mutation.js) call [notifyDentalGradingCompletion](../../Backend/services/notifications/dental-grading.js). The helper skips delivery if the patient or staff ID is missing. It catches notification errors separately from the record save.

## What the patient receives

The helper targets the patient ID with `staff:notification`, type `dental_grading_completed` and preference module `emr`. The message contains a JSON-encoded title and body. Delivery depends on [channel preferences and availability](notifications.md). An offline patient may receive fallback email if enabled and configured.

The helper skips teeth with no legend, the `PRESENT` legend or a missing tooth index. It formats each remaining item as a label and tooth number, such as “Tooth filling - Tooth 24”. The body previews up to eight items and reports the remaining count. The `recommendations` array retains the full list. An empty list produces a message saying no tooth-specific recommendations were marked.

## Verification

Run the [helper tests](../../Backend/services/notifications/dental-grading.test.js). For an integration check, use synthetic records and an isolated mail sink. Verify create and update, a different patient's inbox, disabled fallback, empty recommendations and more than eight entries. Confirm the saved grade can still be read after a delivery failure.
