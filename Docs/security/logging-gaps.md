# Remaining monitoring gaps

| Gap | Consequence and owner action |
| --- | --- |
| Missing upstream evidence | Unlogged actions, failed audit inserts, an interrupted status flush and direct SQL changes can be invisible. Application owners reconcile route-specific tests against source records each release. |
| Correlation | No historical backfill. Anonymous and background actions may lack a session. Login attempts cannot guarantee a matching authenticated session. Use local request, run and job IDs for investigations. |
| Aggregation | Denials and throttles can be grouped. The exported data cannot identify individual IP addresses or reliably attribute password spraying. Avoid rules assuming per-request counts or a unique person. |
| Delivery and retention | A stopped worker cannot expire rows. Capacity replacement, source cleanup, filters, database failure and queue expiry can lose evidence. Monitor counters, PostgreSQL warnings, oldest age and independent synthetic canaries. |
| Host boundary | Host authentication, proxy, firewall, physical access, power, recovery journal and restic results are outside this feed. Operations must monitor them independently, including a missing heartbeat. |
| Trust and availability | One Pi is a single point of failure. Privileged local changes can remove evidence. Maintain protected off-device backups and receiver access logs. Test loss of network, disk pressure and restore time. |

Before switching on real delivery, record site-specific thresholds, on-call cover, receiver acceptance tests and privacy approval in the [handover record](../operations/production-handover.md).
