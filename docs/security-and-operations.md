# Security and operating controls

BKMS tracks physical custody. The digital acceptance screen requires the recipient to explicitly confirm the physical exchange after receiving the key. Bank staff still need a written physical handling and incident procedure.

## Application controls

| Area | Application behavior |
| --- | --- |
| Identity | Staff numbers are unique. New employee accounts await administrator approval. Inactive, rejected, suspended, and deactivated accounts are denied access. |
| Passwords and sessions | Passwords are salted and hashed. Sessions use an HTTP-only cookie and the database stores a hash of the session token. Login failures are limited and accounts can be temporarily locked. |
| Password recovery | An employee can request a reset without revealing account existence. An MFA-enrolled administrator must re-enter their password and authenticator code, record an identity-verification reason, and deliver the temporary password displayed once through a bank-approved channel. Existing employee sessions are revoked and the employee must change the password at sign-in. |
| Administrator MFA | The first administrator must enroll a TOTP authenticator before privileged operations. Subsequent administrator logins require a current code. |
| Authorization | The API checks role, account status, branch/department policy, key access, current custodian, intended recipient, and handover status. A QR code alone grants no authority. |
| Deadline and custody | The API sets the five-minute deadline and checks it before acceptance. Custody changes only after an authorized acceptance, within the same database transaction as the handover completion. |
| Critical keys | A key can require an independent administrator approval before the intended recipient may complete a handover. The approving administrator must be separate from the sender and recipient. |
| Audit | Sensitive actions append audit events with actor, target, time, request information, before/after values where relevant, and a hash link to the previous event. Administrators can verify the chain; the normal API has no audit edit/delete route. |
| Notifications | The application stores in-app notices for registration, handover, missing-key, overdue-key, and unauthorized key-action events. |
| Operating limits | Administrators can change new-session lifetime, the approaching-expiry reminder threshold, and the failed-login lockout threshold. Changes require a reason and are audited. The five-minute handover window remains fixed. |

The audit hash chain makes accidental or unsophisticated record changes detectable. Because it lives in the same database, a database administrator with full write access could replace the chain. A production bank deployment needs independent, immutable audit export and alerting. `SESSION_SECRET` also protects stored TOTP secrets, so rotation requires a controlled re-encryption or re-enrollment plan.

## Web and network controls

Run the public application over HTTPS. Camera access on mobile browsers normally requires a secure origin. Configure the reverse proxy, TLS certificates, HSTS, request size limits, and trusted proxy settings according to bank standards. Restrict PostgreSQL to the API network and require encrypted database transport. Keep the API and web app on the configured allowed origin; the API validates the origin of state-changing requests.

The PWA can cache static files for installability. Handover, takeover, approval, and cancellation require an online API response. An offline screen or cached countdown is not proof of completed custody transfer.

## Key and QR label handling

- Print one QR label per physical key. The label is an identifier, not a secret or a second factor.
- If a label is damaged or copied, follow an incident procedure and rotate/reprint the identifier through an authorized administrator process.
- Keep human-readable key IDs and descriptions free of vault combinations, alarm details, or other sensitive operational information.
- Confirm the physical key reference before accepting an incoming transfer.

## Required bank controls beyond this repository

The application does not by itself provide a bank-grade identity provider, email/web-push delivery, immutable off-system audit retention, backup/restore, TLS termination, security monitoring, or operational key reconciliation. The administrator-assisted password reset depends on a bank-approved identity verification and secure delivery process; MFA recovery needs an additional controlled procedure. Directory/SSO integration, configurable retention, and joint custody with two simultaneous custodians require additional policy and implementation work. These are production gates, not features to assume from a successful local demo.

Before live use, test concurrent handovers, expiry at the exact deadline, administrator overrides, account suspension during a pending transfer, loss of network during acceptance, and recovery after a database outage. Test with a production-like PostgreSQL deployment and real bank roles, using test keys only.
