# Turnover checklist

**Release decision pending.** This is a proposed handoff package. The receiving institution supplies its approved policies, contacts, deployment evidence and signatures. Use a controlled copy for each release.

Use the [technical maintainer manual](../manuals/maintainer-manual.pdf) for service custody and the [administrator manual](../manuals/administrator-manual.pdf) for portal authority. Record the [edition](../editions.md) delivered alongside the application release.

## Prepare the package

1. Assign the outgoing maintainer, incoming operator, clinic lead, privacy contact, release approver and support owner. Record the site, release commit, image digest, mobile build and handoff window.
2. Deliver the source repository and release tags, lockfiles, CI configuration, build instructions, architecture map and migration history. Verify the incoming operator can obtain the exact release independently.
3. Complete the [asset register](assets.md). Transfer access through approved account invitations and secret storage. Record custody references only. Confirm recovery access before retiring outgoing access.
4. Provide the [printable handbook](handbook.pdf), [clinic brochure](../outreach/clinic-overview.pdf), [separate role manuals](../manuals/README.md) and the [documentation index](../README.md). Add the approved portal addresses, support contacts and local procedures to the site copy.
5. Use the [role sheets](../README.md#school-clinic-turnover), [workshop plan](../training/training-and-uat-plan.pdf) and [acceptance exercises](acceptance.md). Record attendance, results, retests and unresolved risks in the [decision record](sign-off.md).

## Decide whether the service can open

Complete [privacy and credential reset](privacy-and-credential-reset.md) and [cutover checks](go-live-and-cutover-checklist.md). Use the [turnover certificate](official-turnover-certificate.md) for receipt.

Review the [issue register](issues.md) and all eight checks in [production handover](../operations/production-handover.md). Record the actual target evidence alongside each check. Hold release if critical clinical data, permissions, recovery or transaction integrity remain uncertain.

A documentation delivery signature acknowledges receipt. Production approval is a separate decision. The service owner confirms the support window, escalation path, backup owner and next recovery drill. Recheck former maintainer access after transfer.
