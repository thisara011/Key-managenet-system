# Architecture and custody model

BKMS is a browser application backed by an API and PostgreSQL. The API is the authority for identity, key custody, transaction deadlines, and audit records. A camera scan reads only a key identifier; the API decides which actions the signed-in user may take.

```mermaid
flowchart LR
  Employee[Employee browser / PWA] -->|HTTPS, session cookie| API[Express API]
  Admin[Administrator browser] -->|HTTPS, session cookie| API
  API --> Auth[Authentication and authorization]
  API --> Custody[Handover state machine]
  API --> AdminSvc[Administration and reporting]
  Auth --> DB[(PostgreSQL)]
  Custody --> DB
  AdminSvc --> DB
  Expiry[Server expiration worker] --> DB
  API --> Expiry
  Custody --> Notify[In-app notifications]
  Notify --> DB
  API --> Audit[Audit events]
  Audit --> DB
```

## Logical data model

This diagram shows the business relationships. The Prisma schema in `apps/api/prisma/schema.prisma` is the source of truth for table names and constraints.

```mermaid
erDiagram
  BRANCH ||--o{ USER : employs
  BRANCH ||--o{ DEPARTMENT : contains
  BRANCH ||--o{ KEY_ASSET : owns
  DEPARTMENT ||--o{ USER : employs
  DEPARTMENT ||--o{ KEY_ASSET : controls
  KEY_CATEGORY ||--o{ KEY_ASSET : classifies
  USER ||--o{ KEY_ASSET : currently_custodies
  KEY_ASSET ||--o{ HANDOVER : transferred_in
  USER ||--o{ HANDOVER : initiates
  USER ||--o{ HANDOVER : receives
  USER ||--o{ SESSION : authenticates
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_LOG : acts_in
  USER ||--o{ KEY_ACCESS_PERMISSION : receives
  KEY_ASSET ||--o{ KEY_ACCESS_PERMISSION : permits
  USER ||--o{ CUSTODY_RECORD : held_by
  KEY_ASSET ||--o{ CUSTODY_RECORD : historical_custody
  SYSTEM_SETTING {
    int id PK
    int sessionTimeoutMinutes
    int reminderThresholdSeconds
    int maxLoginFailures
  }

  USER {
    string id PK
    string staffNumber UK
    string role
    string status
    boolean mustChangePassword
  }
  KEY_ASSET {
    string id PK
    string keyCode UK
    string qrToken UK
    string custodianId FK
    string status
  }
  HANDOVER {
    string id PK
    string keyId FK
    string senderId FK
    string recipientId FK
    string status
    datetime initiatedAt
    datetime expiresAt
    datetime completedAt
  }
  CUSTODY_RECORD {
    string id PK
    string keyId FK
    string userId FK
    datetime startedAt
    datetime endedAt
  }
  AUDIT_LOG {
    string id PK
    string action
    datetime createdAt
  }
```

## Handover state machine

```mermaid
stateDiagram-v2
  [*] --> PendingTakeover: current custodian initiates
  PendingTakeover --> Completed: intended recipient accepts in time
  PendingTakeover --> Cancelled: initiator cancels
  PendingTakeover --> Expired: server deadline passes
  Completed --> [*]
  Cancelled --> [*]
  Expired --> [*]
```

- The current custodian is unchanged while a handover is pending.
- The server sets the start and expiry times. The browser countdown is display only.
- Only an active, approved recipient named in the handover may accept it.
- Acceptance and custody reassignment happen in one database transaction.
- A second pending handover for the same key is rejected. Expired and cancelled handovers remain in history.
- For keys configured for independent approval, a different authorized administrator must approve the pending transfer before acceptance.
- All timestamps are stored in UTC. The interface presents local times for the user; the operating timezone for this project is Asia/Colombo.

## QR code trust boundary

The QR code contains an opaque key identifier, without names, staff numbers, or account data. Scanning it does not authenticate the holder. The API authenticates the session, checks the user's status and permissions, looks up the current custodian and any active handover, then returns the permitted action. A photographed or copied QR code must not be enough to transfer a key.

## Concurrency and expiration

The API checks the five-minute deadline at acceptance and also expires pending transactions in the background. The database transaction and key-level locking prevent two requests from changing custody concurrently. Expiration is idempotent: a completed or cancelled handover cannot later be expired.

## Deployment boundary

The browser and API can run behind a bank-approved HTTPS reverse proxy. PostgreSQL should be on a private network with encrypted connections, restricted credentials, monitoring, and a tested backup and restore procedure. A production identity provider, notification delivery, and policy controls must be approved by the bank before operational use.
