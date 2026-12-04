# HTTP API

The browser calls the API under `/api` on the same origin. JSON is used for requests and responses except QR SVG and report downloads. Protected endpoints require the session cookie set by login. An active account is required; administrator endpoints also require the `ADMIN` role and completed MFA enrollment. State-changing requests must carry the configured `APP_ORIGIN` as their `Origin` header. The API, not the browser, determines the actions permitted by a QR scan.

Errors use `{ "error": "CODE", "message": "Human-readable explanation" }` with an appropriate HTTP status. `GET /api/health` returns `{ "ok": true }` for process health.

## Authentication

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Submit a new employee account with `fullName`, unique `staffNumber`, `branchId`, `departmentId`, and `password`. The account awaits approval. |
| `POST` | `/api/auth/login` | Log in with `staffNumber`, `password`, and an MFA `code` when enrolled. Sets a session cookie. |
| `POST` | `/api/auth/logout` | Revoke the current session and clear its cookie. |
| `GET` | `/api/auth/me` | Return the signed-in user and whether administrator MFA setup is required. |
| `POST` | `/api/auth/mfa/setup` | Start optional TOTP enrollment for a signed-in employee, or required enrollment for an administrator. |
| `POST` | `/api/auth/mfa/enable` | Complete enrollment using `{ "code": "123456" }` from the authenticator. |
| `POST` | `/api/auth/password/change` | Change the signed-in user's password with `currentPassword` and `newPassword`; include an MFA `code` when enrolled. Other sessions are revoked. |
| `POST` | `/api/auth/password/recovery-request` | Submit a staff number for administrator review. The response is generic to avoid revealing whether an account exists. |

`GET /api/meta/public` provides branch, department, and category choices needed by registration and key management.

## Keys and handovers

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/keys` | List visible keys and their current custody and pending handover data; optional `search`. |
| `POST` | `/api/keys` | Administrator creates a key and its unique QR identifier. |
| `GET` | `/api/keys/scan/:token` | Resolve a scanned QR identifier and return `{ key, availableAction, pendingHandover? }`. The action is `handover`, `takeover`, or `none`. |
| `GET` | `/api/keys/:id/eligible-recipients` | List active employees authorized to receive this key. |
| `GET` | `/api/keys/:id/qr.svg` | View/print a labeled QR code. Add `?download=1` to download the SVG. |
| `POST` | `/api/keys/:id/assign` | Administrator assignment or reassignment with `custodianId` and mandatory `reason`; critical assigned keys require the normal handover flow. |
| `PATCH` | `/api/keys/:id/status` | Administrator changes an operational key status with `status` and mandatory `reason`. |
| `POST` | `/api/keys/:id/report-lost` | Custodian or administrator flags a missing key with a mandatory `reason`. |
| `GET` | `/api/handovers` | List handovers visible to the signed-in user; optional `status`, `keyId`, `direction`, UTC `from`/`to` filters. |
| `POST` | `/api/handovers` | Initiate a five-minute handover with `keyId`, `recipientId`, scanned `scanToken`, and optional `remarks`. |
| `POST` | `/api/handovers/:id/accept` | Intended recipient confirms receipt before the server deadline, with scanned `scanToken` and `confirmedPhysicalExchange: true` in the request body. |
| `POST` | `/api/handovers/:id/cancel` | Sender cancels a pending handover with a reason. |
| `POST` | `/api/handovers/:id/approve` | Independent administrator approves a critical-key handover with a reason. |

The server rejects self-transfers, duplicate active handovers, expired or cancelled requests, unauthorized recipients, and custody changes by anyone other than the intended recipient. A successful acceptance updates both the handover and key custodian in one transaction.

## Notifications and administration

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/notifications` | List the signed-in user's in-app notifications. |
| `POST` | `/api/notifications/:id/read` | Mark one of the signed-in user's notices as read. |
| `GET` | `/api/admin/summary` | Dashboard counts, recent handovers, and weekly activity. |
| `GET` | `/api/admin/analytics` | Daily, weekly, or monthly handover trends (`period=daily|weekly|monthly`), branch and department movement counts, frequent keys, average completion time, and current employee custody. The response includes `truncated` when the 5,000-record analysis limit is reached. |
| `GET` | `/api/admin/events` | Authenticated server-sent refresh events for live administrator views; the browser also polls if the stream is unavailable. |
| `GET` | `/api/admin/employees` | List accounts for approval and management. |
| `POST` | `/api/admin/employees/:id/decision` | Change account status with `decision=APPROVE|REJECT|SUSPEND|DEACTIVATE|REACTIVATE` and a reason for non-approval decisions. |
| `POST` | `/api/admin/employees/:id/reset-password` | After out-of-band identity verification, reset an active employee with `reason`, `adminPassword`, and MFA `code`. Returns a temporary password once, revokes employee sessions, and requires a password change at next sign-in. |
| `GET`, `POST` | `/api/admin/branches` | List and create branches. |
| `GET`, `POST` | `/api/admin/departments` | List and create departments. |
| `GET`, `POST` | `/api/admin/categories` | List and create key categories. |
| `GET` | `/api/admin/audit` | Review audit events in pages of up to 100; pass the previous `nextCursor` as `cursor`. |
| `GET` | `/api/admin/audit/verify` | Recompute the audit hash chain and report its integrity or the first broken record. |
| `GET` | `/api/admin/key-access` | List explicit key access grants; optional `keyId` filter. |
| `POST` | `/api/admin/key-access` | Grant key access to an employee with `keyId`, `userId`, and `reason`. |
| `DELETE` | `/api/admin/key-access/:id` | Revoke an explicit grant with a `reason` body. |
| `GET` | `/api/admin/settings` | Read the fixed five-minute handover window and configurable session lifetime, reminder threshold, and login lockout threshold. |
| `PATCH` | `/api/admin/settings` | Update `sessionTimeoutMinutes` (15–480), `reminderThresholdSeconds` (30–120), and `maxLoginFailures` (3–10), with a mandatory `reason`. Existing sessions retain their original expiry. |
| `GET` | `/api/admin/reports` | Retrieve `movements`, `custody`, `pending`, `expired`, `reconciliation`, `key-history`, `employee-custody`, `branch-keys`, or `security` data. Filter with `keyId`, `employeeId`, `branchId`, and optional UTC `from`/`to` where relevant. Use `format=json|csv|xlsx|pdf`. JSON returns `{ type, generatedAt, rows }`. Each request is audited. |

Printed QR codes contain `BKMS:<opaque random token>`. The scan endpoint accepts the raw token or that prefixed value. Possession of the token is insufficient to act; the server validates the account, key, and transaction on every request. See the route implementations in `apps/api/src` for exact validation and additional filters. Request and response contracts should be versioned before integration with other bank systems.

The `reconciliation` report is a custody snapshot; it does not record a physical end-of-day sign-off.
Reports currently return up to 5,000 rows per request. Large bank deployments need paginated or streamed exports and a retention policy.
The analytics view reads up to 5,000 recent handovers and custody rows in its selected period. Its `truncated` flag means the view is incomplete; use a filtered report or a database-backed aggregate for larger installations.
