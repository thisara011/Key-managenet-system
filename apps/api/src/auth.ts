import { Router } from 'express';
import { Prisma, type User } from '@prisma/client';
import { appendAudit } from './audit.js';
import { prisma, userSelect } from './db.js';
import { asyncRoute, clientMeta, fail, requireUser, requiredString } from './http.js';
import { decryptSecret, encryptSecret, hashPassword, newToken, newTotpSecret, sessionHash, verifyPassword, verifyTotp } from './security.js';
import { getSystemSettings } from './settings.js';

export const authRouter = Router();
const COOKIE_NAME = process.env.NODE_ENV === 'production' ? '__Host-bkms_session' : 'bkms_session';
const attempts = new Map<string, { count: number; resetAt: number }>();

export function cookieToken(header: string | undefined): string | null {
  const item = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return item ? decodeURIComponent(item.slice(COOKIE_NAME.length + 1)) : null;
}

export function publicUser<T extends { role: string; mfaEnabled: boolean }>(user: T) {
  return { ...user, mfaSetupRequired: user.role === 'ADMIN' && !user.mfaEnabled };
}

function consumeAttempt(ip: string, staff: string): void {
  const key = `${ip}:${staff}`;
  const now = Date.now();
  const value = attempts.get(key);
  if (!value || value.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return;
  }
  value.count++;
  if (value.count > 10) fail(429, 'RATE_LIMITED', 'Too many login attempts. Try again later');
}

function clearAttempts(ip: string, staff: string): void {
  attempts.delete(`${ip}:${staff}`);
}

function passwordPolicy(password: string): void {
  if (password.length < 12 || password.length > 128 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    fail(400, 'WEAK_PASSWORD', 'Use 12–128 characters with upper and lower case letters, a number, and a symbol');
  }
}

function setSessionCookie(res: import('express').Response, token: string, sessionMs: number): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: sessionMs,
  });
}

authRouter.post('/register', asyncRoute(async (req, res) => {
  consumeAttempt(req.ip ?? 'unknown', 'REGISTRATION');
  const fullName = requiredString(req.body.fullName, 'Full name', 120);
  const staffNumber = requiredString(req.body.staffNumber, 'Staff number', 24).toUpperCase();
  if (!/^[A-Z0-9-]{3,24}$/.test(staffNumber)) fail(400, 'INVALID_STAFF_NUMBER', 'Staff number must use 3–24 letters, numbers, or dashes');
  const branchId = requiredString(req.body.branchId, 'Branch ID', 50);
  const departmentId = requiredString(req.body.departmentId, 'Department ID', 50);
  const password = requiredString(req.body.password, 'Password', 128);
  passwordPolicy(password);
  if (req.body.confirmPassword !== undefined && req.body.confirmPassword !== password) fail(400, 'PASSWORD_MISMATCH', 'Passwords do not match');
  const department = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!department || department.branchId !== branchId) fail(400, 'INVALID_DEPARTMENT', 'Select a department in the selected branch');
  const passwordHash = await hashPassword(password);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: { fullName, staffNumber, branchId, departmentId, passwordHash }, select: userSelect });
    const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
    if (admins.length) await tx.notification.createMany({ data: admins.map((admin) => ({ userId: admin.id, title: 'Employee registration pending', message: `${fullName} (${staffNumber}) requested access.` })) });
    await appendAudit(tx, { actorId: created.id, action: 'EMPLOYEE_REGISTERED', targetType: 'User', targetId: created.id, after: { staffNumber, branchId, departmentId, status: created.status }, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ user: publicUser(user) });
}));

authRouter.post('/password/recovery-request', asyncRoute(async (req, res) => {
  const staffNumber = typeof req.body.staffNumber === 'string' ? req.body.staffNumber.trim().toUpperCase().slice(0, 24) : '';
  consumeAttempt(req.ip ?? 'unknown', 'RECOVERY_ALL');
  consumeAttempt(req.ip ?? 'unknown', `RECOVERY:${staffNumber}`);
  if (/^[A-Z0-9-]{3,24}$/.test(staffNumber)) {
    const user = await prisma.user.findUnique({ where: { staffNumber } });
    if (user?.status === 'ACTIVE') {
      await prisma.$transaction(async (tx) => {
        const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
        if (admins.length) await tx.notification.createMany({ data: admins.map((admin) => ({ userId: admin.id, title: 'Password recovery requested', message: `Verify ${staffNumber} through the bank's identity process before resetting access.` })) });
        await appendAudit(tx, { actorId: null, action: 'PASSWORD_RECOVERY_REQUESTED', targetType: 'User', targetId: user.id, ...clientMeta(req) });
      });
    }
  }
  res.json({ ok: true, message: 'If the account exists, an administrator will review the request.' });
}));

authRouter.post('/login', asyncRoute(async (req, res) => {
  const staffNumber = requiredString(req.body.staffNumber, 'Staff number', 24).toUpperCase();
  const password = requiredString(req.body.password, 'Password', 128);
  consumeAttempt(req.ip ?? 'unknown', staffNumber);
  const settings = await getSystemSettings();
  const user = await prisma.user.findUnique({ where: { staffNumber } });
  const correct = user ? await verifyPassword(password, user.passwordHash) : false;
  if (!user || !correct) {
    if (user) {
      const failedLogins = user.failedLogins + 1;
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins, lockedUntil: failedLogins >= settings.maxLoginFailures ? new Date(Date.now() + 15 * 60_000) : undefined } });
    }
    await prisma.$transaction((tx) => appendAudit(tx, { actorId: user?.id ?? null, action: 'LOGIN_FAILED', targetType: 'User', targetId: user?.id ?? null, reason: 'Invalid credentials', ...clientMeta(req) }));
    fail(401, 'INVALID_CREDENTIALS', 'Invalid staff number or password');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) fail(423, 'ACCOUNT_LOCKED', 'Account temporarily locked. Try again later');
  if (user.status !== 'ACTIVE') fail(403, 'ACCOUNT_NOT_ACTIVE', 'Account is not active');
  if (user.mfaEnabled) {
    const code = typeof req.body.code === 'string' ? req.body.code : '';
    if (!code) fail(428, 'MFA_REQUIRED', 'Enter your authenticator code');
    if (!user.mfaSecretEnc || !verifyTotp(decryptSecret(user.mfaSecretEnc), code)) {
      const failedLogins = user.failedLogins + 1;
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins, lockedUntil: failedLogins >= settings.maxLoginFailures ? new Date(Date.now() + 15 * 60_000) : undefined } });
      await prisma.$transaction((tx) => appendAudit(tx, { actorId: user.id, action: 'MFA_FAILED', targetType: 'User', targetId: user.id, ...clientMeta(req) }));
      fail(401, 'INVALID_MFA_CODE', 'Invalid authenticator code');
    }
  }
  const token = newToken();
  const sessionMs = settings.sessionTimeoutMinutes * 60_000;
  const publicRecord = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await tx.session.create({ data: { userId: user.id, tokenHash: sessionHash(token), expiresAt: new Date(Date.now() + sessionMs) } });
    await appendAudit(tx, { actorId: user.id, action: 'LOGIN_SUCCESS', targetType: 'User', targetId: user.id, ...clientMeta(req) });
    return tx.user.findUniqueOrThrow({ where: { id: user.id }, select: userSelect });
  });
  clearAttempts(req.ip ?? 'unknown', staffNumber);
  setSessionCookie(res, token, sessionMs);
  res.json({ user: publicUser(publicRecord) });
}));

authRouter.get('/me', asyncRoute(async (req, res) => {
  if (!req.authUser) return res.json({ user: null });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.authUser.id }, select: userSelect });
  return res.json({ user: publicUser(user) });
}));

authRouter.post('/logout', asyncRoute(async (req, res) => {
  if (req.sessionId) await prisma.session.deleteMany({ where: { id: req.sessionId } });
  res.clearCookie(COOKIE_NAME, { path: '/', sameSite: 'strict', secure: process.env.NODE_ENV === 'production' });
  res.json({ ok: true });
}));

authRouter.post('/mfa/setup', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  if (user.mfaEnabled) fail(409, 'MFA_ALREADY_ENABLED', 'Multi-factor authentication is already enabled');
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecretEnc: encryptSecret(secret) } });
  const label = encodeURIComponent(`BKMS:${user.staffNumber}`);
  res.json({ secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=BKMS&algorithm=SHA1&digits=6&period=30` });
}));

authRouter.post('/mfa/enable', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const code = requiredString(req.body.code, 'Authenticator code', 6);
  if (!user.mfaPendingSecretEnc || !verifyTotp(decryptSecret(user.mfaPendingSecretEnc), code)) fail(400, 'INVALID_MFA_CODE', 'Invalid authenticator code');
  const updated = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { mfaSecretEnc: user.mfaPendingSecretEnc, mfaPendingSecretEnc: null, mfaEnabled: true } });
    await tx.session.deleteMany({ where: { userId: user.id, id: { not: req.sessionId } } });
    await appendAudit(tx, { actorId: user.id, action: 'MFA_ENABLED', targetType: 'User', targetId: user.id, ...clientMeta(req) });
    return tx.user.findUniqueOrThrow({ where: { id: user.id }, select: userSelect });
  });
  res.json({ user: publicUser(updated) });
}));

authRouter.post('/password/change', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  consumeAttempt(req.ip ?? 'unknown', `PASSWORD_CHANGE:${user.id}`);
  const currentPassword = requiredString(req.body.currentPassword, 'Current password', 128);
  const newPassword = requiredString(req.body.newPassword, 'New password', 128);
  passwordPolicy(newPassword);
  if (!await verifyPassword(currentPassword, user.passwordHash)) fail(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
  if (user.mfaEnabled) {
    const code = typeof req.body.code === 'string' ? req.body.code : '';
    if (!user.mfaSecretEnc || !verifyTotp(decryptSecret(user.mfaSecretEnc), code)) fail(403, 'INVALID_MFA_CODE', 'Current authenticator code is required');
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await tx.session.deleteMany({ where: { userId: user.id, id: { not: req.sessionId } } });
    await appendAudit(tx, { actorId: user.id, action: 'PASSWORD_CHANGED', targetType: 'User', targetId: user.id, ...clientMeta(req) });
  });
  clearAttempts(req.ip ?? 'unknown', `PASSWORD_CHANGE:${user.id}`);
  res.json({ ok: true });
}));
