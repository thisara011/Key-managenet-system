import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { encryptSecret, hashPassword, newToken, newTotpSecret, sessionHash, totp, verifyPassword } from '../src/security.js';

const enabled = process.env.BKMS_INTEGRATION_TEST === '1';

test('custody transfer enforces QR, recipient, expiry, and independent approval', { skip: !enabled }, async (t) => {
  assert.match(process.env.DATABASE_URL ?? '', /test/i, 'Integration tests require a disposable test database');
  process.env.APP_ORIGIN = 'http://localhost:5173';
  process.env.SESSION_SECRET ||= 'integration-test-secret-with-at-least-32-characters';

  const suffix = randomBytes(5).toString('hex');
  const branch = await prisma.branch.create({ data: { code: `T${suffix}`, name: `Test branch ${suffix}` } });
  const department = await prisma.department.create({ data: { name: `Operations ${suffix}`, branchId: branch.id } });
  const category = await prisma.keyCategory.create({ data: { name: `Vault ${suffix}` } });
  const passwordHash = await hashPassword('ExamplePassword123!');
  async function employee(name: string, role: 'EMPLOYEE' | 'ADMIN' = 'EMPLOYEE') {
    return prisma.user.create({ data: { fullName: name, staffNumber: `${name.replaceAll(' ', '').toUpperCase()}${suffix.toUpperCase()}`, passwordHash, role, status: 'ACTIVE', branchId: branch.id, departmentId: department.id, mfaEnabled: role === 'ADMIN' } });
  }
  const sender = await employee('Sender');
  const recipient = await employee('Recipient');
  const outsider = await employee('Outsider');
  const approver = await employee('Checker', 'ADMIN');
  const approverSecret = newTotpSecret();
  await prisma.user.update({ where: { id: approver.id }, data: { mfaSecretEnc: encryptSecret(approverSecret) } });

  async function key(label: string, requiresApproval = false) {
    const created = await prisma.keyAsset.create({ data: { keyCode: `${label.toUpperCase()}${suffix}`, name: label, referenceNumber: `${label}-ref-${suffix}`, qrToken: newToken(24), branchId: branch.id, departmentId: department.id, categoryId: category.id, custodianId: sender.id, status: 'ASSIGNED', requiresApproval } });
    await prisma.custodyRecord.create({ data: { keyId: created.id, userId: sender.id } });
    return created;
  }
  const ordinary = await key('Ordinary');
  const expiring = await key('Expiring');
  const critical = await key('Critical', true);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  async function cookie(userId: string) {
    const token = newToken();
    await prisma.session.create({ data: { userId, tokenHash: sessionHash(token), expiresAt: new Date(Date.now() + 60_000) } });
    return `bkms_session=${token}`;
  }
  const senderCookie = await cookie(sender.id);
  const recipientCookie = await cookie(recipient.id);
  const outsiderCookie = await cookie(outsider.id);
  const approverCookie = await cookie(approver.id);

  const qrResponse = await fetch(`${base}/api/keys/${ordinary.id}/qr.svg`, { headers: { Cookie: approverCookie } });
  assert.equal(qrResponse.status, 200);
  assert.match(await qrResponse.text(), new RegExp(ordinary.keyCode));

  async function post(path: string, body: unknown, session: string, origin = 'http://localhost:5173') {
    const response = await fetch(`${base}/api${path}`, { method: 'POST', headers: { Origin: origin, Cookie: session, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as Record<string, any> };
  }

  assert.equal((await post('/handovers', { keyId: ordinary.id, recipientId: recipient.id, scanToken: ordinary.qrToken }, outsiderCookie)).status, 403);
  assert.equal((await post('/handovers', { keyId: ordinary.id, recipientId: recipient.id, scanToken: ordinary.qrToken }, senderCookie, 'https://attacker.example')).status, 403);
  const started = await post('/handovers', { keyId: ordinary.id, recipientId: recipient.id, scanToken: ordinary.qrToken }, senderCookie);
  assert.equal(started.status, 201);
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: ordinary.id } })).custodianId, sender.id);
  assert.equal((await post('/handovers', { keyId: ordinary.id, recipientId: outsider.id, scanToken: ordinary.qrToken }, senderCookie)).status, 403);
  const handoverId = started.body.handover.id as string;
  assert.equal((await post(`/handovers/${handoverId}/accept`, { scanToken: ordinary.qrToken, confirmedPhysicalExchange: true }, outsiderCookie)).status, 403);
  assert.equal((await post(`/handovers/${handoverId}/accept`, { scanToken: newToken(24), confirmedPhysicalExchange: true }, recipientCookie)).status, 403);
  assert.equal((await post(`/handovers/${handoverId}/accept`, { scanToken: ordinary.qrToken }, recipientCookie)).status, 400);
  assert.equal((await post(`/handovers/${handoverId}/accept`, { scanToken: ordinary.qrToken, confirmedPhysicalExchange: true }, recipientCookie)).status, 200);
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: ordinary.id } })).custodianId, recipient.id);
  assert.equal((await prisma.custodyRecord.count({ where: { keyId: ordinary.id, endedAt: null } })), 1);
  assert.equal((await post(`/handovers/${handoverId}/accept`, { scanToken: ordinary.qrToken, confirmedPhysicalExchange: true }, recipientCookie)).status, 409);

  const expiringStart = await post('/handovers', { keyId: expiring.id, recipientId: recipient.id, scanToken: expiring.qrToken }, senderCookie);
  assert.equal(expiringStart.status, 201);
  const expiringId = expiringStart.body.handover.id as string;
  await prisma.handover.update({ where: { id: expiringId }, data: { initiatedAt: new Date(Date.now() - 600_000), expiresAt: new Date(Date.now() - 1_000) } });
  assert.equal((await post(`/handovers/${expiringId}/accept`, { scanToken: expiring.qrToken, confirmedPhysicalExchange: true }, recipientCookie)).status, 409);
  assert.equal((await prisma.handover.findUniqueOrThrow({ where: { id: expiringId } })).status, 'EXPIRED');
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: expiring.id } })).custodianId, sender.id);

  const criticalStart = await post('/handovers', { keyId: critical.id, recipientId: recipient.id, scanToken: critical.qrToken }, senderCookie);
  assert.equal(criticalStart.status, 201);
  const criticalId = criticalStart.body.handover.id as string;
  assert.equal((await post(`/handovers/${criticalId}/accept`, { scanToken: critical.qrToken, confirmedPhysicalExchange: true }, recipientCookie)).status, 409);
  assert.equal((await post(`/handovers/${criticalId}/approve`, { reason: 'Verified physical exchange' }, approverCookie)).status, 200);
  assert.equal((await post(`/handovers/${criticalId}/accept`, { scanToken: critical.qrToken, confirmedPhysicalExchange: true }, recipientCookie)).status, 200);
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: critical.id } })).custodianId, recipient.id);

  const otherDepartment = await prisma.department.create({ data: { name: `Other team ${suffix}`, branchId: branch.id } });
  const otherTeamUser = await prisma.user.create({ data: { fullName: 'Other team', staffNumber: `OTHERTEAM${suffix}`, passwordHash, role: 'EMPLOYEE', status: 'ACTIVE', branchId: branch.id, departmentId: otherDepartment.id } });
  const otherTeamCookie = await cookie(otherTeamUser.id);
  const blockedScan = await fetch(`${base}/api/keys/scan/${ordinary.qrToken}`, { headers: { Cookie: otherTeamCookie } });
  assert.equal(blockedScan.status, 403);

  const missing = await key('Missing');
  assert.equal((await post(`/keys/${missing.id}/report-lost`, { reason: 'Could not find the sealed key pouch' }, outsiderCookie)).status, 403);
  assert.equal((await post(`/keys/${missing.id}/report-lost`, { reason: 'Could not find the sealed key pouch' }, senderCookie)).status, 200);
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: missing.id } })).status, 'LOST_MISSING');
  assert.equal(await prisma.notification.count({ where: { userId: approver.id, title: 'Missing key reported' } }), 1);

  const overdueResponse = await fetch(`${base}/api/keys/${expiring.id}/status`, { method: 'PATCH', headers: { Origin: 'http://localhost:5173', Cookie: approverCookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'OVERDUE', reason: 'Physical return missed the branch deadline' }) });
  assert.equal(overdueResponse.status, 200);
  assert.equal((await prisma.keyAsset.findUniqueOrThrow({ where: { id: expiring.id } })).status, 'OVERDUE');
  assert.equal(await prisma.notification.count({ where: { userId: sender.id, title: 'Key marked overdue' } }), 1);

  const reset = await post(`/admin/employees/${recipient.id}/reset-password`, { reason: 'Identity verified in person at branch', adminPassword: 'ExamplePassword123!', code: totp(approverSecret) }, approverCookie);
  assert.equal(reset.status, 200);
  const temporaryPassword = reset.body.temporaryPassword as string;
  assert(temporaryPassword.length >= 12);
  const resetEmployee = await prisma.user.findUniqueOrThrow({ where: { id: recipient.id }, select: { staffNumber: true, passwordHash: true } });
  assert.equal(resetEmployee.staffNumber, recipient.staffNumber);
  assert.equal(await verifyPassword(temporaryPassword, resetEmployee.passwordHash), true, 'Reset password must match the persisted hash');
  assert.equal(await prisma.session.count({ where: { userId: recipient.id } }), 0);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ staffNumber: recipient.staffNumber, password: temporaryPassword }) });
  assert.equal(login.status, 200, `Temporary-password login failed: ${JSON.stringify(await login.clone().json())}`);
  assert.equal(((await login.json()) as Record<string, any>).user.mustChangePassword, true);
  const newCookie = login.headers.get('set-cookie')?.split(';')[0];
  assert(newCookie);
  assert.equal((await fetch(`${base}/api/keys`, { headers: { Cookie: newCookie } })).status, 403);
  assert.equal((await post('/auth/password/change', { currentPassword: temporaryPassword, newPassword: 'NewSecurePassword123!' }, newCookie)).status, 200);
  assert.equal((await fetch(`${base}/api/keys`, { headers: { Cookie: newCookie } })).status, 200);

  const settingsResponse = await fetch(`${base}/api/admin/settings`, { headers: { Cookie: approverCookie } });
  assert.equal(settingsResponse.status, 200);
  assert.equal(((await settingsResponse.json()) as Record<string, any>).settings.handoverWindowSeconds, 300);
  const changedSettings = await fetch(`${base}/api/admin/settings`, { method: 'PATCH', headers: { Origin: 'http://localhost:5173', Cookie: approverCookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionTimeoutMinutes: 120, reminderThresholdSeconds: 45, maxLoginFailures: 4, reason: 'Approved test policy' }) });
  assert.equal(changedSettings.status, 200);
  assert.equal(((await changedSettings.json()) as Record<string, any>).settings.maxLoginFailures, 4);
});
