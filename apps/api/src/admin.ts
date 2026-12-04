import { Router } from 'express';
import { createHash } from 'node:crypto';
import { KeyStatus, Prisma, type AccountStatus } from '@prisma/client';
import { analyticsWindow, summarizeAnalytics, type AnalyticsPeriod } from './analytics.js';
import { appendAudit } from './audit.js';
import { handoverInclude, keyInclude, prisma, userSelect } from './db.js';
import { serializable } from './handovers.js';
import { asyncRoute, clientMeta, fail, optionalString, requireAdmin, requiredString } from './http.js';
import { toCsv, toPdf, toXlsx, type ReportRow } from './report-export.js';
import { decryptSecret, hashPassword, newToken, verifyPassword, verifyTotp } from './security.js';
import { getSystemSettings } from './settings.js';

export const adminRouter = Router();
const resetAttempts = new Map<string, { count: number; until: number }>();

function colomboDayStart(value = new Date()): Date {
  const local = new Date(value.getTime() + 5.5 * 60 * 60_000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - 5.5 * 60 * 60_000);
}

async function summary() {
  const today = colomboDayStart();
  const [totalKeys, activeEmployees, assignedKeys, unassignedKeys, pendingHandovers, completedToday, expiredTransactions, cancelledTransactions, pendingApprovals, overdueKeys, lostKeys] = await Promise.all([
    prisma.keyAsset.count(),
    prisma.user.count({ where: { role: 'EMPLOYEE', status: 'ACTIVE' } }),
    prisma.keyAsset.count({ where: { custodianId: { not: null } } }),
    prisma.keyAsset.count({ where: { custodianId: null } }),
    prisma.handover.count({ where: { status: 'PENDING_TAKEOVER', expiresAt: { gt: new Date() } } }),
    prisma.handover.count({ where: { status: 'COMPLETED', completedAt: { gte: today } } }),
    prisma.handover.count({ where: { status: 'EXPIRED' } }),
    prisma.handover.count({ where: { status: 'CANCELLED' } }),
    prisma.user.count({ where: { role: 'EMPLOYEE', status: 'PENDING_APPROVAL' } }),
    prisma.keyAsset.count({ where: { status: KeyStatus.OVERDUE } }),
    prisma.keyAsset.count({ where: { status: KeyStatus.LOST_MISSING } }),
  ]);
  return { totalKeys, activeEmployees, assignedKeys, unassignedKeys, pendingHandovers, completedToday, expiredTransactions, cancelledTransactions, pendingApprovals, overdueKeys, lostKeys };
}

adminRouter.get('/summary', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const [current, recentHandovers, week] = await Promise.all([
    summary(),
    prisma.handover.findMany({ include: handoverInclude, orderBy: { initiatedAt: 'desc' }, take: 10 }),
    prisma.handover.findMany({ where: { initiatedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }, select: { initiatedAt: true, status: true } }),
  ]);
  const weeklyActivity = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(colomboDayStart().getTime() - (6 - index) * 86_400_000);
    const next = new Date(day.getTime() + 86_400_000);
    return { date: new Date(day.getTime() + 5.5 * 60 * 60_000).toISOString().slice(0, 10), day: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Colombo', weekday: 'short' }).format(day), completed: week.filter((item) => item.initiatedAt >= day && item.initiatedAt < next && item.status === 'COMPLETED').length, expired: week.filter((item) => item.initiatedAt >= day && item.initiatedAt < next && item.status === 'EXPIRED').length };
  });
  res.json({ summary: current, recentHandovers, weeklyActivity });
}));

adminRouter.get('/analytics', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const supplied = typeof req.query.period === 'string' ? req.query.period : 'daily';
  if (!['daily', 'weekly', 'monthly'].includes(supplied)) fail(400, 'INVALID_PERIOD', 'Use daily, weekly, or monthly');
  const period = supplied as AnalyticsPeriod;
  const now = new Date();
  const { startUtc } = analyticsWindow(period, now);
  const [handovers, custody] = await Promise.all([
    prisma.handover.findMany({
      where: { initiatedAt: { gte: startUtc }, status: { in: ['COMPLETED', 'EXPIRED'] } },
      select: { status: true, initiatedAt: true, durationSeconds: true, key: { select: { id: true, keyCode: true, name: true, branch: { select: { id: true, name: true } }, department: { select: { id: true, name: true } } } } },
      orderBy: { initiatedAt: 'desc' }, take: 5_001,
    }),
    prisma.keyAsset.findMany({
      where: { custodianId: { not: null } },
      select: { custodian: { select: { id: true, fullName: true, staffNumber: true } } },
      orderBy: { keyCode: 'asc' }, take: 5_001,
    }),
  ]);
  res.json(summarizeAnalytics(period, handovers, custody, now));
}));

adminRouter.get('/employees', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const where: Prisma.UserWhereInput = { role: 'EMPLOYEE' };
  if (status && ['PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'].includes(status)) where.status = status as AccountStatus;
  const employees = await prisma.user.findMany({ where, select: userSelect, orderBy: { createdAt: 'desc' }, take: 500 });
  res.json({ employees });
}));

adminRouter.post('/employees/:id/decision', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const decision = requiredString(req.body.decision, 'Decision', 20).toUpperCase();
  const reason = optionalString(req.body.reason, 500);
  const states: Record<string, { from: AccountStatus[]; to: AccountStatus }> = {
    APPROVE: { from: ['PENDING_APPROVAL'], to: 'ACTIVE' },
    REJECT: { from: ['PENDING_APPROVAL'], to: 'REJECTED' },
    SUSPEND: { from: ['ACTIVE'], to: 'SUSPENDED' },
    DEACTIVATE: { from: ['ACTIVE', 'SUSPENDED'], to: 'DEACTIVATED' },
    REACTIVATE: { from: ['SUSPENDED', 'DEACTIVATED'], to: 'ACTIVE' },
  };
  const transition = states[decision];
  if (!transition) fail(400, 'INVALID_DECISION', 'Unsupported account decision');
  if (decision !== 'APPROVE' && !reason) fail(400, 'REASON_REQUIRED', 'A reason is required for this decision');
  const employee = await serializable(async (tx) => {
    const current = await tx.user.findUnique({ where: { id: req.params.id } });
    if (!current || current.role !== 'EMPLOYEE') fail(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
    if (!transition.from.includes(current.status)) fail(409, 'INVALID_STATUS_TRANSITION', 'This decision is not valid for the current account status');
    if (decision === 'DEACTIVATE') {
      const heldKeys = await tx.keyAsset.count({ where: { custodianId: current.id } });
      if (heldKeys) fail(409, 'EMPLOYEE_HOLDS_KEYS', 'Reassign held keys before deactivation');
    }
    const updated = await tx.user.update({ where: { id: current.id }, data: { status: transition.to }, select: userSelect });
    if (transition.to !== 'ACTIVE') await tx.session.deleteMany({ where: { userId: current.id } });
    await tx.notification.create({ data: { userId: current.id, title: `Account ${transition.to.toLowerCase().replace('_', ' ')}`, message: reason ? `Account status updated: ${reason}` : `Your BKMS account is now ${transition.to.toLowerCase()}.` } });
    await appendAudit(tx, { actorId: admin.id, action: `EMPLOYEE_${decision}`, targetType: 'User', targetId: current.id, before: { status: current.status }, after: { status: transition.to }, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ employee });
}));

adminRouter.post('/employees/:id/reset-password', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const reason = requiredString(req.body.reason, 'Identity verification reason', 500);
  const adminPassword = requiredString(req.body.adminPassword, 'Administrator password', 128);
  const code = requiredString(req.body.code, 'Authenticator code', 6);
  const attempt = resetAttempts.get(admin.id);
  if (attempt && attempt.until > Date.now() && attempt.count >= 5) fail(429, 'RATE_LIMITED', 'Too many reset attempts. Try again later');
  const valid = admin.mfaSecretEnc && await verifyPassword(adminPassword, admin.passwordHash) && verifyTotp(decryptSecret(admin.mfaSecretEnc), code);
  if (!valid) {
    const count = attempt && attempt.until > Date.now() ? attempt.count + 1 : 1;
    resetAttempts.set(admin.id, { count, until: Date.now() + 15 * 60_000 });
    await prisma.$transaction((tx) => appendAudit(tx, { actorId: admin.id, action: 'PASSWORD_RESET_REAUTH_FAILED', targetType: 'User', targetId: req.params.id, reason: 'Invalid administrator reauthentication', ...clientMeta(req) }));
    fail(403, 'REAUTHENTICATION_FAILED', 'Administrator password or authenticator code is incorrect');
  }
  resetAttempts.delete(admin.id);
  const temporaryPassword = `${newToken(24)}Aa1!`;
  const passwordHash = await hashPassword(temporaryPassword);
  const employee = await serializable(async (tx) => {
    const current = await tx.user.findUnique({ where: { id: req.params.id } });
    if (!current || current.role !== 'EMPLOYEE' || current.status !== 'ACTIVE') fail(404, 'ACTIVE_EMPLOYEE_NOT_FOUND', 'Active employee not found');
    const updated = await tx.user.update({ where: { id: current.id }, data: { passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null }, select: userSelect });
    await tx.session.deleteMany({ where: { userId: current.id } });
    await tx.notification.create({ data: { userId: current.id, title: 'Password reset', message: 'An administrator reset your password. Change the temporary password immediately after signing in.' } });
    await appendAudit(tx, { actorId: admin.id, action: 'EMPLOYEE_PASSWORD_RESET', targetType: 'User', targetId: current.id, after: { mustChangePassword: true, sessionsRevoked: true }, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ employee, temporaryPassword });
}));

adminRouter.get('/branches', asyncRoute(async (req, res) => {
  requireAdmin(req);
  res.json({ branches: await prisma.branch.findMany({ orderBy: { name: 'asc' } }) });
}));

adminRouter.post('/branches', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const name = requiredString(req.body.name, 'Branch name', 120);
  const code = requiredString(req.body.code, 'Branch code', 20).toUpperCase();
  const branch = await prisma.$transaction(async (tx) => {
    const created = await tx.branch.create({ data: { name, code } });
    await appendAudit(tx, { actorId: admin.id, action: 'BRANCH_CREATED', targetType: 'Branch', targetId: created.id, after: { name, code }, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ branch });
}));

adminRouter.get('/departments', asyncRoute(async (req, res) => {
  requireAdmin(req);
  res.json({ departments: await prisma.department.findMany({ include: { branch: true }, orderBy: { name: 'asc' } }) });
}));

adminRouter.post('/departments', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const name = requiredString(req.body.name, 'Department name', 120);
  const branchId = requiredString(req.body.branchId, 'Branch ID', 50);
  const department = await prisma.$transaction(async (tx) => {
    if (!await tx.branch.findUnique({ where: { id: branchId } })) fail(400, 'BRANCH_NOT_FOUND', 'Branch not found');
    const created = await tx.department.create({ data: { name, branchId }, include: { branch: true } });
    await appendAudit(tx, { actorId: admin.id, action: 'DEPARTMENT_CREATED', targetType: 'Department', targetId: created.id, after: { name, branchId }, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ department });
}));

adminRouter.get('/categories', asyncRoute(async (req, res) => {
  requireAdmin(req);
  res.json({ categories: await prisma.keyCategory.findMany({ orderBy: { name: 'asc' } }) });
}));

adminRouter.post('/categories', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const name = requiredString(req.body.name, 'Category name', 120);
  const category = await prisma.$transaction(async (tx) => {
    const created = await tx.keyCategory.create({ data: { name } });
    await appendAudit(tx, { actorId: admin.id, action: 'CATEGORY_CREATED', targetType: 'KeyCategory', targetId: created.id, after: { name }, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ category });
}));

adminRouter.get('/key-access', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const keyId = typeof req.query.keyId === 'string' ? req.query.keyId : undefined;
  const grants = await prisma.keyAccessPermission.findMany({ where: keyId ? { keyId } : {}, include: { user: { select: userSelect }, key: { select: { id: true, keyCode: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: 500 });
  res.json({ grants });
}));

adminRouter.post('/key-access', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const keyId = requiredString(req.body.keyId, 'Key ID', 50);
  const userId = requiredString(req.body.userId, 'Employee ID', 50);
  const reason = requiredString(req.body.reason, 'Grant reason', 500);
  const grant = await serializable(async (tx) => {
    const [key, user] = await Promise.all([tx.keyAsset.findUnique({ where: { id: keyId } }), tx.user.findUnique({ where: { id: userId } })]);
    if (!key || !user || user.role !== 'EMPLOYEE' || user.status !== 'ACTIVE') fail(400, 'INVALID_GRANT', 'Select an existing key and active employee');
    const created = await tx.keyAccessPermission.create({ data: { keyId, userId } });
    await appendAudit(tx, { actorId: admin.id, action: 'KEY_ACCESS_GRANTED', targetType: 'KeyAccessPermission', targetId: created.id, after: { keyId, userId }, reason, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ grant });
}));

adminRouter.delete('/key-access/:id', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const reason = requiredString(req.body.reason, 'Revocation reason', 500);
  await serializable(async (tx) => {
    const current = await tx.keyAccessPermission.findUnique({ where: { id: req.params.id } });
    if (!current) fail(404, 'GRANT_NOT_FOUND', 'Key access grant not found');
    const key = await tx.keyAsset.findUniqueOrThrow({ where: { id: current.keyId } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: current.userId } });
    if ((user.branchId !== key.branchId || user.departmentId !== key.departmentId) && (key.custodianId === user.id || await tx.handover.count({ where: { keyId: key.id, recipientId: user.id, status: 'PENDING_TAKEOVER' } }) > 0)) {
      fail(409, 'GRANT_IN_USE', 'Resolve current custody or pending handover before revoking this grant');
    }
    await tx.keyAccessPermission.delete({ where: { id: current.id } });
    await appendAudit(tx, { actorId: admin.id, action: 'KEY_ACCESS_REVOKED', targetType: 'KeyAccessPermission', targetId: current.id, before: { keyId: current.keyId, userId: current.userId }, reason, ...clientMeta(req) });
  });
  res.json({ ok: true });
}));

adminRouter.get('/audit', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  const records = await prisma.auditLog.findMany({ include: { actor: { select: userSelect } }, orderBy: { createdAt: 'desc' }, take: 100, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  const audit = records.map(({ beforeJson, afterJson, targetType, targetId, ...record }) => ({ ...record, targetType, targetId, keyId: targetType === 'KeyAsset' ? targetId : null, handoverId: targetType === 'Handover' ? targetId : null, previousValue: beforeJson ? JSON.parse(beforeJson) : null, newValue: afterJson ? JSON.parse(afterJson) : null }));
  res.json({ audit, nextCursor: records.length === 100 ? records[99]?.id : null });
}));

adminRouter.get('/audit/verify', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const chain = await prisma.auditChain.findUnique({ where: { id: 1 } });
  let previous = 'GENESIS';
  let checked = 0;
  let brokenRecordId: string | null = null;
  while (checked < 100_000) {
    const record = await prisma.auditLog.findUnique({ where: { prevHash: previous } });
    if (!record) break;
    const payload = {
      actorId: record.actorId,
      action: record.action,
      targetType: record.targetType,
      targetId: record.targetId,
      beforeJson: record.beforeJson,
      afterJson: record.afterJson,
      reason: record.reason,
      ipAddress: record.ipAddress,
      userAgent: record.userAgent,
      prevHash: record.prevHash,
      createdAt: record.createdAt.toISOString(),
    };
    const expected = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    checked++;
    if (expected !== record.hash) {
      brokenRecordId = record.id;
      break;
    }
    previous = record.hash;
  }
  const total = await prisma.auditLog.count();
  const valid = !brokenRecordId && checked === total && previous === (chain?.lastHash ?? 'GENESIS');
  res.json({ valid, checked, total, brokenRecordId, chainHead: chain?.lastHash ?? 'GENESIS', limitReached: checked >= 100_000 });
}));

adminRouter.get('/settings', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const settings = await getSystemSettings();
  res.json({ settings: { handoverWindowSeconds: 300, sessionTimeoutMinutes: settings.sessionTimeoutMinutes, reminderThresholdSeconds: settings.reminderThresholdSeconds, maxLoginFailures: settings.maxLoginFailures } });
}));

adminRouter.patch('/settings', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const reason = requiredString(req.body.reason, 'Change reason', 500);
  const sessionTimeoutMinutes = Number(req.body.sessionTimeoutMinutes);
  const reminderThresholdSeconds = Number(req.body.reminderThresholdSeconds);
  const maxLoginFailures = Number(req.body.maxLoginFailures);
  if (!Number.isInteger(sessionTimeoutMinutes) || sessionTimeoutMinutes < 15 || sessionTimeoutMinutes > 480) fail(400, 'INVALID_SESSION_TIMEOUT', 'Session timeout must be 15–480 minutes');
  if (!Number.isInteger(reminderThresholdSeconds) || reminderThresholdSeconds < 30 || reminderThresholdSeconds > 120) fail(400, 'INVALID_REMINDER_THRESHOLD', 'Reminder threshold must be 30–120 seconds');
  if (!Number.isInteger(maxLoginFailures) || maxLoginFailures < 3 || maxLoginFailures > 10) fail(400, 'INVALID_LOCKOUT_THRESHOLD', 'Lockout threshold must be 3–10 failed logins');
  const settings = await serializable(async (tx) => {
    const previous = await tx.systemSetting.findUnique({ where: { id: 1 } });
    const values = { sessionTimeoutMinutes, reminderThresholdSeconds, maxLoginFailures };
    const updated = await tx.systemSetting.upsert({ where: { id: 1 }, create: { id: 1, ...values }, update: values });
    await appendAudit(tx, { actorId: admin.id, action: 'SYSTEM_SETTINGS_CHANGED', targetType: 'SystemSetting', targetId: '1', before: previous ? { sessionTimeoutMinutes: previous.sessionTimeoutMinutes, reminderThresholdSeconds: previous.reminderThresholdSeconds, maxLoginFailures: previous.maxLoginFailures } : null, after: values, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ settings: { handoverWindowSeconds: 300, sessionTimeoutMinutes: settings.sessionTimeoutMinutes, reminderThresholdSeconds: settings.reminderThresholdSeconds, maxLoginFailures: settings.maxLoginFailures } });
}));

async function reportRows(type: string, from?: Date, to?: Date, keyId?: string, employeeId?: string, branchId?: string): Promise<ReportRow[]> {
  if (['movements', 'pending', 'expired', 'key-history'].includes(type)) {
    const where: Prisma.HandoverWhereInput = {};
    if (type === 'pending') where.status = 'PENDING_TAKEOVER';
    if (type === 'expired') where.status = 'EXPIRED';
    if (from || to) where.initiatedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (keyId) where.keyId = keyId;
    if (employeeId) where.OR = [{ senderId: employeeId }, { recipientId: employeeId }];
    if (branchId) where.key = { branchId };
    const transfers = await prisma.handover.findMany({ where, include: handoverInclude, orderBy: { initiatedAt: 'desc' }, take: 5000 });
    return transfers.map((item) => ({ transactionId: item.id, keyId: item.key.keyCode, keyName: item.key.name, branch: item.key.branch.name, department: item.key.department.name, senderStaff: item.sender.staffNumber, recipientStaff: item.recipient.staffNumber, status: item.status, approvalStatus: item.approvalStatus, initiatedAtUtc: item.initiatedAt.toISOString(), expiresAtUtc: item.expiresAt.toISOString(), completedAtUtc: item.completedAt?.toISOString() ?? null, durationSeconds: item.durationSeconds, remarks: item.remarks }));
  }
  if (['custody', 'reconciliation', 'employee-custody', 'branch-keys'].includes(type)) {
    const keys = await prisma.keyAsset.findMany({ where: { ...(keyId ? { id: keyId } : {}), ...(employeeId ? { custodianId: employeeId } : {}), ...(branchId ? { branchId } : {}) }, include: keyInclude, orderBy: { keyCode: 'asc' }, take: 5000 });
    return keys.map((key) => ({ keyId: key.keyCode, keyName: key.name, category: key.category.name, branch: key.branch.name, department: key.department.name, custodianStaff: key.custodian?.staffNumber ?? null, custodianName: key.custodian?.fullName ?? null, status: key.status, lastHandoverAtUtc: key.lastHandoverAt?.toISOString() ?? null }));
  }
  if (type === 'security') {
    const records = await prisma.auditLog.findMany({ where: { ...(employeeId ? { actorId: employeeId } : {}), ...((from || to) ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) }, include: { actor: { select: userSelect } }, orderBy: { createdAt: 'desc' }, take: 5000 });
    return records.map((record) => ({ auditId: record.id, action: record.action, actorStaff: record.actor?.staffNumber ?? null, targetType: record.targetType, targetId: record.targetId, reason: record.reason, ipAddress: record.ipAddress, createdAtUtc: record.createdAt.toISOString(), hash: record.hash }));
  }
  fail(400, 'INVALID_REPORT_TYPE', 'Unsupported report type');
}

adminRouter.get('/reports', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const type = typeof req.query.type === 'string' ? req.query.type : 'movements';
  const format = typeof req.query.format === 'string' ? req.query.format : 'json';
  const from = typeof req.query.from === 'string' ? new Date(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' ? new Date(req.query.to) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) fail(400, 'INVALID_DATE', 'Invalid report date');
  if (from && to && from > to) fail(400, 'INVALID_DATE_RANGE', 'From date must precede to date');
  const keyId = typeof req.query.keyId === 'string' ? requiredString(req.query.keyId, 'Key ID', 50) : undefined;
  const employeeId = typeof req.query.employeeId === 'string' ? requiredString(req.query.employeeId, 'Employee ID', 50) : undefined;
  const branchId = typeof req.query.branchId === 'string' ? requiredString(req.query.branchId, 'Branch ID', 50) : undefined;
  if (type === 'key-history' && !keyId) fail(400, 'KEY_REQUIRED', 'Select a key for its history');
  if (type === 'employee-custody' && !employeeId) fail(400, 'EMPLOYEE_REQUIRED', 'Select an employee');
  if (type === 'branch-keys' && !branchId) fail(400, 'BRANCH_REQUIRED', 'Select a branch');
  const rows = await reportRows(type, from, to, keyId, employeeId, branchId);
  if (!['json', 'csv', 'xlsx', 'pdf'].includes(format)) fail(400, 'INVALID_FORMAT', 'Supported formats: json, csv, xlsx, pdf');
  await prisma.$transaction((tx) => appendAudit(tx, { actorId: admin.id, action: format === 'json' ? 'REPORT_VIEWED' : 'REPORT_EXPORTED', targetType: 'Report', targetId: type, after: { format, rowCount: rows.length, from: from?.toISOString(), to: to?.toISOString(), keyId, employeeId, branchId }, ...clientMeta(req) }));
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bkms-${type}.csv"`);
    res.send(toCsv(rows));
    return;
  }
  if (format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="bkms-${type}.xlsx"`);
    res.send(await toXlsx(rows, type));
    return;
  }
  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="bkms-${type}.pdf"`);
    res.send(await toPdf(rows, type));
    return;
  }
  res.json({ type, generatedAt: new Date().toISOString(), rows });
}));
