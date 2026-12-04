import { Router } from 'express';
import QRCode from 'qrcode';
import { KeyStatus, Prisma, type KeyAsset, type User } from '@prisma/client';
import { appendAudit } from './audit.js';
import { keyInclude, prisma, userSelect } from './db.js';
import { serializable } from './handovers.js';
import { asyncRoute, clientMeta, fail, optionalString, requireAdmin, requireUser, requiredString } from './http.js';
import { newToken } from './security.js';

export const keyRouter = Router();

export function normalizeScanToken(value: unknown): string {
  const supplied = requiredString(value, 'Scanned QR code', 100);
  const token = supplied.startsWith('BKMS:') ? supplied.slice(5) : supplied;
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) fail(400, 'INVALID_QR_CODE', 'Invalid BKMS QR code');
  return token;
}

export function visibleKey<T extends { qrToken: string }>(key: T, user: User): Omit<T, 'qrToken'> | T {
  if (user.role === 'ADMIN') return key;
  const { qrToken: _ignored, ...rest } = key;
  return rest;
}

async function checkPlacement(tx: Prisma.TransactionClient, branchId: string, departmentId: string): Promise<void> {
  const department = await tx.department.findUnique({ where: { id: departmentId } });
  if (!department || department.branchId !== branchId) fail(400, 'INVALID_DEPARTMENT', 'Department must belong to branch');
}

async function assertCustodianEligible(tx: Prisma.TransactionClient, key: { id?: string; branchId: string; departmentId: string }, userId: string): Promise<User> {
  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== 'EMPLOYEE' || user.status !== 'ACTIVE') fail(400, 'INVALID_CUSTODIAN', 'Select an active employee');
  const grant = key.id ? await tx.keyAccessPermission.findUnique({ where: { userId_keyId: { userId, keyId: key.id } } }) : null;
  if (!grant && (user.branchId !== key.branchId || user.departmentId !== key.departmentId)) fail(403, 'CUSTODIAN_NOT_AUTHORIZED', 'Employee is not authorized for this branch and department');
  return user;
}

keyRouter.get('/', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : '';
  const where: Prisma.KeyAssetWhereInput = user.role === 'ADMIN' ? {} : {
    OR: [{ custodianId: user.id }, { handovers: { some: { status: 'PENDING_TAKEOVER', OR: [{ senderId: user.id }, { recipientId: user.id }] } } }],
  };
  if (search) where.AND = [{ OR: [{ keyCode: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }, { referenceNumber: { contains: search, mode: 'insensitive' } }] }];
  const keys = await prisma.keyAsset.findMany({ where, include: keyInclude, orderBy: { keyCode: 'asc' }, take: 500 });
  const pending = keys.length ? await prisma.handover.findMany({ where: { keyId: { in: keys.map((key) => key.id) }, status: 'PENDING_TAKEOVER' }, include: { sender: { select: userSelect }, recipient: { select: userSelect } } }) : [];
  const pendingByKey = new Map(pending.map((item) => [item.keyId, item]));
  res.json({ keys: keys.map((key) => ({ ...visibleKey(key, user), pendingHandover: pendingByKey.get(key.id) ?? null })) });
}));

keyRouter.get('/scan/:token', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const token = normalizeScanToken(req.params.token);
  const key = await prisma.keyAsset.findUnique({ where: { qrToken: token }, include: keyInclude });
  if (!key) fail(404, 'KEY_NOT_FOUND', 'Key not found');
  const permission = await prisma.keyAccessPermission.findUnique({ where: { userId_keyId: { userId: user.id, keyId: key.id } } });
  if (user.role !== 'ADMIN' && key.custodianId !== user.id && (user.branchId !== key.branchId || user.departmentId !== key.departmentId) && !permission) {
    fail(403, 'KEY_ACCESS_DENIED', 'Key is outside your authorized branch or department');
  }
  const pendingHandover = await prisma.handover.findFirst({ where: { keyId: key.id, status: 'PENDING_TAKEOVER' }, include: { sender: { select: userSelect }, recipient: { select: userSelect }, approver: { select: userSelect } } });
  let availableAction: 'handover' | 'takeover' | 'none' = 'none';
  if (user.role === 'EMPLOYEE') {
    if (pendingHandover?.recipientId === user.id && pendingHandover.expiresAt > new Date() && pendingHandover.approvalStatus !== 'PENDING') availableAction = 'takeover';
    else if (!pendingHandover && key.custodianId === user.id && key.status === KeyStatus.ASSIGNED) availableAction = 'handover';
  }
  const canViewHandover = user.role === 'ADMIN' || pendingHandover?.senderId === user.id || pendingHandover?.recipientId === user.id;
  res.json({ key: visibleKey(key, user), availableAction, pendingHandover: canViewHandover ? pendingHandover : null });
}));

keyRouter.get('/:id/eligible-recipients', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const key = await prisma.keyAsset.findUnique({ where: { id: req.params.id } });
  if (!key) fail(404, 'KEY_NOT_FOUND', 'Key not found');
  if (user.role !== 'ADMIN' && key.custodianId !== user.id) fail(403, 'NOT_CUSTODIAN', 'Only the custodian can choose a recipient');
  const employees = await prisma.user.findMany({ where: { role: 'EMPLOYEE', status: 'ACTIVE', id: { not: key.custodianId ?? undefined }, OR: [{ branchId: key.branchId, departmentId: key.departmentId }, { accessPermissions: { some: { keyId: key.id } } }] }, select: userSelect, orderBy: { fullName: 'asc' } });
  res.json({ employees: employees.map(publicRecipient) });
}));

function publicRecipient<T extends { role: string; mfaEnabled: boolean }>(user: T) {
  return { ...user, mfaSetupRequired: false };
}

keyRouter.post('/', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const keyCode = requiredString(req.body.keyCode, 'Key ID', 40).toUpperCase();
  const name = requiredString(req.body.name, 'Key name', 120);
  const referenceNumber = requiredString(req.body.referenceNumber, 'Reference number', 80);
  const branchId = requiredString(req.body.branchId, 'Branch ID', 50);
  const departmentId = requiredString(req.body.departmentId, 'Department ID', 50);
  const categoryId = requiredString(req.body.categoryId, 'Category ID', 50);
  const description = optionalString(req.body.description);
  const custodianId = req.body.custodianId ? requiredString(req.body.custodianId, 'Custodian ID', 50) : null;
  const requiresApproval = req.body.requiresApproval === true;
  const key = await serializable(async (tx) => {
    await checkPlacement(tx, branchId, departmentId);
    if (!await tx.keyCategory.findUnique({ where: { id: categoryId } })) fail(400, 'INVALID_CATEGORY', 'Category not found');
    if (custodianId) await assertCustodianEligible(tx, { branchId, departmentId }, custodianId);
    const created = await tx.keyAsset.create({ data: { keyCode, name, referenceNumber, description, branchId, departmentId, categoryId, custodianId, requiresApproval, qrToken: newToken(24), status: custodianId ? KeyStatus.ASSIGNED : KeyStatus.UNASSIGNED }, include: keyInclude });
    if (custodianId) await tx.custodyRecord.create({ data: { keyId: created.id, userId: custodianId } });
    await appendAudit(tx, { actorId: admin.id, action: 'KEY_CREATED', targetType: 'KeyAsset', targetId: created.id, after: { keyCode, branchId, departmentId, categoryId, custodianId, requiresApproval }, ...clientMeta(req) });
    return created;
  });
  res.status(201).json({ key });
}));

keyRouter.get('/:id/qr.svg', asyncRoute(async (req, res) => {
  requireAdmin(req);
  const key = await prisma.keyAsset.findUnique({ where: { id: req.params.id } });
  if (!key) fail(404, 'KEY_NOT_FOUND', 'Key not found');
  const qrImage = await QRCode.toDataURL(`BKMS:${key.qrToken}`, { margin: 2, width: 300, errorCorrectionLevel: 'M' });
  const label = key.keyCode.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="370" viewBox="0 0 340 370"><rect width="340" height="370" fill="#fff"/><image href="${qrImage}" x="20" y="12" width="300" height="300"/><text x="170" y="345" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#102a43">${label}</text></svg>`;
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${key.keyCode.replace(/[^A-Za-z0-9_-]/g, '_')}.svg"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(svg);
}));

keyRouter.post('/:id/assign', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const custodianId = requiredString(req.body.custodianId, 'Custodian ID', 50);
  const reason = requiredString(req.body.reason, 'Reason', 500);
  const key = await serializable(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "KeyAsset" WHERE id = ${req.params.id} FOR UPDATE`;
    if (!locked.length) fail(404, 'KEY_NOT_FOUND', 'Key not found');
    const current = await tx.keyAsset.findUniqueOrThrow({ where: { id: req.params.id } });
    if (current.requiresApproval && current.custodianId) fail(403, 'CRITICAL_KEY_OVERRIDE_DENIED', 'Critical keys require the normal maker-checker handover process');
    if (current.status === KeyStatus.PENDING_HANDOVER) fail(409, 'HANDOVER_ALREADY_PENDING', 'Cancel or complete the pending handover first');
    if (current.custodianId === custodianId) fail(400, 'ALREADY_ASSIGNED', 'Employee already holds this key');
    await assertCustodianEligible(tx, current, custodianId);
    const now = new Date();
    await tx.custodyRecord.updateMany({ where: { keyId: current.id, endedAt: null }, data: { endedAt: now } });
    await tx.custodyRecord.create({ data: { keyId: current.id, userId: custodianId, startedAt: now } });
    const updated = await tx.keyAsset.update({ where: { id: current.id }, data: { custodianId, status: KeyStatus.ASSIGNED, lastHandoverAt: now, version: { increment: 1 } }, include: keyInclude });
    await tx.notification.create({ data: { userId: custodianId, title: 'Key assigned', message: `${updated.name} was assigned to you by an administrator.` } });
    await appendAudit(tx, { actorId: admin.id, action: 'KEY_ADMIN_ASSIGNED', targetType: 'KeyAsset', targetId: current.id, before: { custodianId: current.custodianId }, after: { custodianId }, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ key });
}));

keyRouter.patch('/:id/status', asyncRoute(async (req, res) => {
  const admin = requireAdmin(req);
  const status = requiredString(req.body.status, 'Key status', 30) as KeyStatus;
  const reason = requiredString(req.body.reason, 'Reason', 500);
  const allowedStatuses: KeyStatus[] = [KeyStatus.ASSIGNED, KeyStatus.UNASSIGNED, KeyStatus.OVERDUE, KeyStatus.LOST_MISSING, KeyStatus.MAINTENANCE, KeyStatus.INACTIVE];
  if (!allowedStatuses.includes(status)) fail(400, 'INVALID_KEY_STATUS', 'Unsupported key status');
  const key = await serializable(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "KeyAsset" WHERE id = ${req.params.id} FOR UPDATE`;
    if (!locked.length) fail(404, 'KEY_NOT_FOUND', 'Key not found');
    const current = await tx.keyAsset.findUniqueOrThrow({ where: { id: req.params.id } });
    if (current.status === KeyStatus.PENDING_HANDOVER) fail(409, 'HANDOVER_ALREADY_PENDING', 'Resolve the pending handover first');
    if (status === KeyStatus.ASSIGNED && !current.custodianId) fail(400, 'NO_CUSTODIAN', 'Assign a custodian first');
    if (status === KeyStatus.UNASSIGNED && current.custodianId) fail(400, 'CUSTODIAN_EXISTS', 'Key still has a custodian');
    const updated = await tx.keyAsset.update({ where: { id: current.id }, data: { status, version: { increment: 1 } }, include: keyInclude });
    if (status === KeyStatus.LOST_MISSING || status === KeyStatus.OVERDUE) {
      const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
      const recipients = [...new Set([...admins.map((item) => item.id), ...(current.custodianId ? [current.custodianId] : [])])];
      if (recipients.length) await tx.notification.createMany({ data: recipients.map((userId) => ({ userId, title: status === KeyStatus.LOST_MISSING ? 'Missing key reported' : 'Key marked overdue', message: `${current.name} (${current.keyCode}) is now ${status.toLowerCase().replace('_', ' ')}.` })) });
    }
    await appendAudit(tx, { actorId: admin.id, action: 'KEY_STATUS_CHANGED', targetType: 'KeyAsset', targetId: current.id, before: { status: current.status }, after: { status }, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ key });
}));

keyRouter.post('/:id/report-lost', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  if (user.role === 'ADMIN') requireAdmin(req);
  const reason = requiredString(req.body.reason, 'Reason', 500);
  const key = await serializable(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "KeyAsset" WHERE id = ${req.params.id} FOR UPDATE`;
    if (!locked.length) fail(404, 'KEY_NOT_FOUND', 'Key not found');
    const current = await tx.keyAsset.findUniqueOrThrow({ where: { id: req.params.id } });
    if (user.role !== 'ADMIN' && current.custodianId !== user.id) fail(403, 'NOT_CUSTODIAN', 'Only the custodian can report this key missing');
    if (current.status === KeyStatus.PENDING_HANDOVER) fail(409, 'HANDOVER_ALREADY_PENDING', 'Resolve the pending handover first');
    const updated = await tx.keyAsset.update({ where: { id: current.id }, data: { status: KeyStatus.LOST_MISSING, version: { increment: 1 } }, include: keyInclude });
    const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
    if (admins.length) await tx.notification.createMany({ data: admins.map((admin) => ({ userId: admin.id, title: 'Missing key reported', message: `${current.name} (${current.keyCode}) was reported missing.` })) });
    await appendAudit(tx, { actorId: user.id, action: 'KEY_REPORTED_MISSING', targetType: 'KeyAsset', targetId: current.id, before: { status: current.status }, after: { status: KeyStatus.LOST_MISSING }, reason, ...clientMeta(req) });
    return updated;
  });
  res.json({ key: visibleKey(key, user) });
}));
