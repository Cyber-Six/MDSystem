# Incident response

Before handover, assign primary and alternate contacts for clinical operations, incident command, infrastructure, application support and privacy. Keep phone numbers and escalation deadlines in the restricted on-call directory. Rehearse with synthetic evidence.

1. **Triage.** Treat suspected patient disclosure, unauthorized privileged changes or loss of clinical access as urgent. Page incident command and clinical operations immediately. For a feed interruption, check the independent host heartbeat and source records before concluding that activity stopped.
2. **Preserve evidence.** Record UTC times, release digest, event IDs, counters, symptoms and actions in the restricted incident system. Preserve relevant source records with access history and a custodian. Keep payloads, clinical screenshots and credentials out of general channels.
3. **Contain.** For an exporter issue, use [shutdown](soc-integration.md) and revoke the receiver token. For account misuse, authorized administrators restrict affected access and revoke sessions. Verify both portals and sockets. For an outage, clinical staff switch to the approved downtime workflow and track items to reconcile.
4. **Assess.** Determine affected time range, users, data classes, actions and availability impact. Involve the privacy lead promptly for applicable notification decisions and deadlines. Document decisions even if exposure remains uncertain.
5. **Recover.** Use a verified release or the [isolated recovery procedure](../operations/recovery.md). Keep email, scheduler and external delivery isolated during restore. Validate permissions, media, queued work and missing or duplicate actions before reopening. Obtain clinical approval.
6. **Close.** Record detection and recovery times, data gaps, notification decisions and unresolved risks. Assign owners and dates to fixes. Repeat the failed scenario in QA and review evidence retention.
