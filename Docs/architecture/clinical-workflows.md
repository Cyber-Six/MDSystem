# Clinical workflow diagrams

Read the [workflow and status guide](../manuals/workflows.md) for the operator steps. These diagrams show where responsibilities change. They omit schema-specific error codes.

## Intake and correction

```mermaid
flowchart LR
    A[Patient draft] --> B[Submit for review]
    B --> C{Staff decision}
    C -->|Revision| D[Patient corrects same ticket]
    D --> E[Resubmit]
    E --> C
    C -->|Approve| F[Check saved record and account status]
    C -->|Reject| G[Review feedback with clinic]
```

Use the [patient intake contract](../features/patient-emr.md) to diagnose a partial submission. After a conflicting decision, reopen the server state before another action.

## Arrival and service

```mermaid
flowchart TD
    A[Scheduled booking] --> B[Record arrival]
    B --> C{Join queue?}
    C -->|Yes| D[Issue linked ticket]
    C -->|No| E[Manage checked-in booking]
    W[Verified walk-in] --> X[Issue standalone ticket]
    D --> F[Call and serve]
    X --> F
    F --> G[Complete ticket and linked booking if present]
    E --> H[Complete booking]
    D -->|Mistake| I[Cancel ticket and keep booking open]
```

Clinical charting and dispensing are separate operations. See [queue transitions](../features/clinic-queue.md) and [consultations](../features/consultations.md).

## Medicine collection

```mermaid
sequenceDiagram
    participant P as Patient
    participant S as Staff
    participant R as Request
    participant I as Inventory
    P->>R: Submit at selected location
    S->>R: Approve pending request
    R-->>P: Approved status
    S->>I: Issue against approved request
    alt Eligible units and matching request
        I->>R: Link transaction and mark completed
        R-->>P: Refresh history
    else Conflict or unavailable stock
        I-->>S: Roll back and reload
    end
```

[Inventory issuance](../features/medical-inventory.md) links actual units to the transaction. A signed prescription PDF follows the [document lifecycle](../features/patient-documents.md).
