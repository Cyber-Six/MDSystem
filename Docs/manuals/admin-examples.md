# Example access assignments

Use these examples to plan a template. They are starting points for review, not built-in roles. Verify prerequisites displayed in the role editor. Use synthetic accounts and the actual clinic scope when testing.

## Reception and booking

Start with View bookings and Record attendance for the same clinic. Add Approve or decline bookings only when this person decides requests. Check that they can check in an arrival and issue a queue ticket. Leave bulk cancellation and schedule changes off unless separately assigned.

## Clinical reviewer

Choose the permitted personal, medical or dental view actions. For decisions, consider Approve or reject profile changes and Review record changes. Test both the relevant pending queue and the record details. Add vital signs or dental chart editing only when those duties are assigned.

## Stock and dispensing

A receiving clerk may need View stock and batches plus Receive stock. A request reviewer may need View requests plus Approve or reject requests. The staff member releasing items needs the applicable views and Dispense approved requests. Confirm the reviewer cannot release stock unless explicitly authorized.

## Communication and reporting

A chat coordinator may need View chat queue, Read conversations and **Decide tickets, manage urgency and suspend or restore requests**. Grant this only to staff authorized to suspend and restore patient requests. Add reply access for the assigned clinician. Consider transfer and takeover separately. For a report reader, start with View reports. Check that export remains unavailable until Export reports is granted.

## Account support

Start with Find accounts. For a support operator who investigates current sign-ins, consider View session counts and Inspect sessions and login attempts across Both. Keep single-session revocation, all-session revocation, account activation and protection changes separate.

## Validate exceptions

Include protected patients in permitted actions expands the reach of already permitted tasks. It cannot replace a missing clinical permission. Approve that scope separately and check that unrelated actions remain denied. The permission reference lists all grant descriptions.

## Screen guide · Review a staff assignment

![Staff Accounts / selected staff member](../assets/screenshots/admin/annotated/assignment.png)

1 Verify branch. 2 Confirm assigned role. 3 Review Suspend staff access. Change this only for an authorized suspension or restoration. Save Changes and verify effective access.

![Check activity](../assets/screenshots/admin/annotated/account-audit.png)

1 Inspect Sessions for remaining access. 2 Check Audit Trail against the approved change. Session activity alone cannot establish attendance.
