# Bank Key Management System (BKMS)

BKMS records physical bank key custody and five-minute handover requests. Employees register, scan a key's QR code, initiate a handover, and accept only handovers addressed to them. Administrators approve accounts, manage the inventory, monitor transfers, and review audit records. The browser app works on desktop and mobile and can be installed as a PWA.

The application uses React/TypeScript (`apps/web`), Express/TypeScript (`apps/api`), Prisma, and PostgreSQL. The API is the source of truth for custody and expiry. A QR code identifies a key; it does not authorize a transfer.

## Frontend-only prototype demo

To present the UI without PostgreSQL or the API, run `npm run dev -w @bkms/web` and open `http://localhost:5173`. The GitHub Pages project URL is [https://thisara011.github.io/Key-managenet-system/](https://thisara011.github.io/Key-managenet-system/); it is published from the `gh-pages` branch. Updates require rebuilding with `VITE_BASE_PATH=/Key-managenet-system/ VITE_DEMO_MODE=true` and manually publishing `apps/web/dist` to that branch. Select one of these accounts on the sign-in screen:

- Handover sender: `DEMOUSER` / `DemoUser123!`
- Handover recipient: `DEMO002` / `DemoReceiver123!`
- Administrator: `DEMOADMIN` / `DemoAdmin123!`

These are mock accounts with sample data, not real bank identities. Start as the sender, scan the Main Vault Key, and initiate a handover to Amara. Sign out, log in as the recipient, scan the same QR code, and accept. Handover changes are stored only in this browser; other actions are not saved. Use **Reset demo** in the banner to repeat the flow. GitHub Pages runs this limited demo without the API; it must not be used for real authentication or key custody.

Use **Open demo QR codes** in the banner to display or print the sample key codes.

## Local setup

Requirements: Node.js 24, npm, and a running PostgreSQL database.

1. Run `npm install` at the repository root.
2. Copy `.env.example` to `apps/api/.env` and set the database URL, a long random session secret, application origin, and initial administrator credentials.
3. Run `npm --workspace @bkms/api run db:generate`.
4. Run `npm --workspace @bkms/api run db:migrate`.
5. Run `npm --workspace @bkms/api run db:seed`.
6. In separate terminals, run `npm --workspace @bkms/api run dev` and `npm --workspace @bkms/web run dev`.
7. Open `http://localhost:5173`. The API runs on `http://localhost:3001` by default; Vite forwards `/api` requests to it.

The seed creates a Head Office branch, Operations department, key categories, and an administrator from the `SEED_ADMIN_*` values. Sign in as that administrator and enroll MFA before using administrator functions. Employees register with a staff number and wait for administrator approval.

For a disposable development database named with `dev`, `test`, or `demo`, set `BKMS_ALLOW_DEMO_SEED=1` and run `npm run db:seed:demo` to add three sample employees and keys. All three demo staff numbers (`DEMO1001`–`DEMO1003`) use `DemoOnlyPassword123!`. The demo seed refuses production mode and must never be run against operational data.

Employees can request password recovery from the sign-in screen. An MFA-enrolled administrator must verify the employee's identity through the bank's process before issuing a temporary password from Employees & approvals. The password is displayed once, and the employee must change it immediately after signing in.

Administrators can adjust session lifetime, reminder timing, and login lockout threshold in Settings. The five-minute handover deadline remains fixed by the custody policy in this build.
The Analytics page shows daily, weekly, and monthly handover outcomes, movements by branch and department, frequently transferred keys, average takeover duration, and current employee custody.

Employees can report a key missing from **My keys**, with an incident reason. Administrators can change a key's operational status from **Key inventory**, also with a reason. Missing and overdue changes notify the relevant users and appear in the audit trail.

For a production build, run `npm --workspace @bkms/api run build` and `npm --workspace @bkms/web run build`. The API's `start` script serves the compiled backend. Serve the web build over HTTPS and route `/api` to the backend.

## Documentation

- [Architecture and data model](docs/architecture.md)
- [API reference](docs/api.md)
- [Security and operating controls](docs/security-and-operations.md)
- [Deployment and production checklist](docs/deployment.md)

## Verification

Run `npm --workspace @bkms/api run test` for backend tests and the two build commands above for TypeScript and frontend compilation. Database integration testing requires a PostgreSQL instance with a disposable database.

## Intended use

This repository is an application baseline. A bank must validate its key custody policy, dual-control rules, identity integration, security controls, backup recovery, and operational procedures before using it for real keys. See the [production checklist](docs/deployment.md).
