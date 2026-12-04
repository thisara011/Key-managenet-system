# Deployment and production checklist

## Local development

Use the steps in the [README](../README.md). `DATABASE_URL` must point to an existing PostgreSQL database. Prisma migrations create the application tables; the seed creates the first branch and administrator. Keep the API and web app on the configured `APP_ORIGIN` so cookies and origin checks work. For a phone to use its camera, serve the web app from an HTTPS origin reachable by that phone; `localhost` is secure only on the same device.

The optional demo seed is limited to a database named for development, testing, or demonstration and explicitly refuses production mode. It inserts sample data directly for local testing and does not represent a bank-approved onboarding or audit procedure.

## Docker Compose demonstration

The repository includes `compose.yaml` and images for PostgreSQL 16, the API, and an Nginx web server. To run it, copy `.env.example` to `.env` at the repository root, set `POSTGRES_PASSWORD`, change the password and host in `DATABASE_URL` to match (`db:5432`), set `APP_ORIGIN=http://localhost:8080`, and choose new session and administrator secrets. Run `docker compose up --build`, then `docker compose exec api npm run db:seed` once to create the initial administrator. Open `http://localhost:8080`.

Compose is a local demonstration topology. It does not add TLS, managed secrets, independent log retention, or backup operations. Docker was not available in the development environment, so this path must be verified on a Docker host before use.

## Production topology

1. Provision a private PostgreSQL instance with encrypted client connections, least-privilege application credentials, monitored storage, and a tested backup and restore process.
2. Configure environment variables from a managed secret store. Generate a high-entropy `SESSION_SECRET` and a one-time administrator password. Never commit real secrets or use the `.env.example` values.
3. Run `npm ci`, `npm --workspace @bkms/api run db:generate`, and `npm --workspace @bkms/api run build` in the API build pipeline. Run `npm --workspace @bkms/web run build` for the browser app.
4. Apply `npm --workspace @bkms/api run db:migrate` as a controlled release step, before the new API version receives traffic. Back up the database and rehearse rollback before schema changes.
5. Run the API with `npm --workspace @bkms/api run start` behind a bank-approved HTTPS reverse proxy. Serve `apps/web/dist` from the same public origin and forward `/api` to the API. Configure trusted proxy headers and TLS termination according to the bank's platform standard.
6. Permit database access only from the API network. Restrict administrative access and emit API, database, and proxy logs to the bank's monitored log platform.
7. Verify registration, administrator approval, QR lookup, handover acceptance, cancellation, expiration, reporting, backup restore, and session expiration in a staging environment using non-production key data.

The application requires an active connection to commit a handover. The PWA service worker is for installability and static assets; offline actions must not be treated as completed.

## Bank approval gates

The following must be decided and validated by Information Security, Operational Risk, and key custody policy owners before real-world use:

- Whether the implemented maker-checker flow satisfies each critical key's dual-control policy. Separate physical custodianship may require a different data model and workflow.
- Branch and department access rules, exceptional transfers, emergency reassignment, and approval authority.
- Identity source and lifecycle, including directory/SSO integration and staff number verification.
- MFA enrollment and recovery, administrator break-glass access, and account lockout handling.
- Physical exchange evidence, end-of-day reconciliation, missing key escalation, and retention periods.
- Penetration testing, privacy review, accessibility review, disaster recovery targets, and audit log export to an independently controlled store.

## Operational checks

- Set all application and database clocks to a synchronized source. Deadlines are generated and enforced by the server in UTC.
- Alert on API errors, database health, missed expiration processing, unusual login failures, attempted unauthorized transfers, and failed backups.
- Periodically restore a backup into an isolated environment and check custody and audit records.
- Rotate secrets using a documented procedure that accounts for active sessions and administrator access.
- Treat a printed QR code as an identifier that can be copied; replace a damaged or compromised label according to bank policy.
