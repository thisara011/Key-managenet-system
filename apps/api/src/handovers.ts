import { ApprovalStatus, KeyStatus, Prisma, TransferStatus, type User } from '@prisma/client';
import { appendAudit } from './audit.js';
import { handoverInclude, keyInclude, prisma } from './db.js';
import { fail } from './http.js';
import { getSystemSettings } from './settings.js';

const WINDOW_MS = 5 * 60 * 1000;

export interface ActionMeta { ipAddress?: string | null; userAgent?: string | null }

export async function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Transaction retry exhausted');
}

async function lockKey(tx: Prisma.TransactionClient, keyId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "KeyAsset" WHERE id = ${keyId} FOR UPDATE`;
  if (rows.length === 0) fail(404, 'KEY_NOT_FOUND', 'Key not found');
}

async function notify(tx: Prisma.TransactionClient, userIds: string[], title: string, message: string): Promise<void> {
  const unique = [...new Set(userIds)];
  if (unique.length) await tx.notification.createMany({ data: unique.map((userId) => ({ userId, title, message })) });
}

async function expireLocked(tx: Prisma.TransactionClient, handoverId: string, now: Date, meta: ActionMeta): Promise<boolean> {
  const handover = await tx.handover.findUnique({ where: { id: handoverId } });
  if (!handover || handover.status !== TransferStatus.PENDING_TAKEOVER || handover.expiresAt > now) return false;
  await tx.handover.update({ where: { id: handoverId }, data: { status: TransferStatus.EXPIRED, expiredAt: now } });
  const key = await tx.keyAsset.findUniqueOrThrow({ where: { id: handover.keyId } });
  await tx.keyAsset.update({ where: { id: handover.keyId }, data: { status: key.custodianId ? KeyStatus.ASSIGNED : KeyStatus.UNASSIGNED, version: { increment: 1 } } });
  await notify(tx, [handover.senderId, handover.recipientId], 'Handover expired', `The handover for ${key.name} expired. Custody remains with the original custodian.`);
  await appendAudit(tx, { action: 'HANDOVER_EXPIRED', actorId: null, targetType: 'Handover', targetId: handover.id, before: { status: handover.status }, after: { status: TransferStatus.EXPIRED, custodianId: key.custodianId }, ...meta });
  return true;
}

export async function expireDueHandovers(): Promise<number> {
  const due = await prisma.handover.findMany({ where: { status: TransferStatus.PENDING_TAKEOVER, expiresAt: { lte: new Date() } }, select: { id: true, keyId: true }, take: 100, orderBy: { expiresAt: 'asc' } });
  let count = 0;
  for (const item of due) {
    const expired = await serializable(async (tx) => {
      await lockKey(tx, item.keyId);
      return expireLocked(tx, item.id, new Date(), {});
    });
    if (expired) count++;
  }
  return count;
}

export async function sendApproachingExpiryReminders(): Promise<number> {
  const now = new Date();
  const settings = await getSystemSettings();
  const soon = new Date(now.getTime() + settings.reminderThresholdSeconds * 1_000);
  const handovers = await prisma.handover.findMany({ where: { status: TransferStatus.PENDING_TAKEOVER, reminderSentAt: null, expiresAt: { gt: now, lte: soon } }, select: { id: true, keyId: true }, take: 100 });
  let count = 0;
  for (const candidate of handovers) {
    const sent = await serializable(async (tx) => {
      await lockKey(tx, candidate.keyId);
      const handover = await tx.handover.findUnique({ where: { id: candidate.id }, include: { key: true } });
      const current = new Date();
      if (!handover || handover.status !== TransferStatus.PENDING_TAKEOVER || handover.reminderSentAt || handover.expiresAt <= current) return false;
      await tx.handover.update({ where: { id: handover.id }, data: { reminderSentAt: current } });
      await notify(tx, [handover.senderId, handover.recipientId], 'Handover expiring soon', `The handover for ${handover.key.name} is approaching its deadline. Open the scanner to review it.`);
      return true;
    });
    if (sent) count++;
  }
  return count;
}

export async function initiateHandover(input: { keyId: string; recipientId: string; scanToken: string; remarks: string | null; sender: User; meta: ActionMeta }) {
  return serializable(async (tx) => {
    await lockKey(tx, input.keyId);
    const key = await tx.keyAsset.findUniqueOrThrow({ where: { id: input.keyId }, include: keyInclude });
    if (key.qrToken !== input.scanToken) fail(403, 'INVALID_SCAN', 'The scanned QR code does not match this key');
    if (key.custodianId !== input.sender.id || key.status !== KeyStatus.ASSIGNED) fail(403, 'NOT_CUSTODIAN', 'Only the current custodian can initiate a handover');
    if (input.sender.id === input.recipientId) fail(400, 'SELF_HANDOVER', 'A key cannot be handed over to its current custodian');
    const recipient = await tx.user.findUnique({ where: { id: input.recipientId } });
    if (!recipient || recipient.role !== 'EMPLOYEE' || recipient.status !== 'ACTIVE') fail(400, 'INVALID_RECIPIENT', 'Select an active employee recipient');
    const explicitAccess = await tx.keyAccessPermission.findUnique({ where: { userId_keyId: { userId: recipient.id, keyId: key.id } } });
    if (!explicitAccess && (recipient.branchId !== key.branchId || recipient.departmentId !== key.departmentId)) {
      fail(403, 'RECIPIENT_NOT_AUTHORIZED', 'Recipient must be authorized for this branch and department');
    }
    const pending = await tx.handover.findFirst({ where: { keyId: key.id, status: TransferStatus.PENDING_TAKEOVER } });
    if (pending) fail(409, 'HANDOVER_ALREADY_PENDING', 'This key already has a pending handover');
    const now = new Date();
    const handover = await tx.handover.create({ data: { keyId: key.id, senderId: input.sender.id, recipientId: recipient.id, remarks: input.remarks, initiatedAt: now, expiresAt: new Date(now.getTime() + WINDOW_MS), approvalStatus: key.requiresApproval ? ApprovalStatus.PENDING : ApprovalStatus.NOT_REQUIRED }, include: handoverInclude });
    await tx.keyAsset.update({ where: { id: key.id }, data: { status: KeyStatus.PENDING_HANDOVER, version: { increment: 1 } } });
    await notify(tx, [recipient.id], 'Incoming key handover', `${input.sender.fullName} initiated a handover of ${key.name}. Scan the physical key to accept within five minutes.`);
    await appendAudit(tx, { actorId: input.sender.id, action: 'HANDOVER_INITIATED', targetType: 'Handover', targetId: handover.id, before: { keyStatus: key.status, custodianId: key.custodianId }, after: { status: handover.status, recipientId: recipient.id, expiresAt: handover.expiresAt }, ...input.meta });
    return handover;
  });
}

export async function acceptHandover(input: { handoverId: string; scanToken: string; recipient: User; meta: ActionMeta }) {
  const pre = await prisma.handover.findUnique({ where: { id: input.handoverId }, select: { keyId: true } });
  if (!pre) fail(404, 'HANDOVER_NOT_FOUND', 'Handover not found');
  const result = await serializable(async (tx) => {
    await lockKey(tx, pre.keyId);
    const handover = await tx.handover.findUniqueOrThrow({ where: { id: input.handoverId }, include: { key: true } });
    if (handover.recipientId !== input.recipient.id) fail(403, 'NOT_RECIPIENT', 'Only the designated recipient may accept');
    if (handover.key.qrToken !== input.scanToken) fail(403, 'INVALID_SCAN', 'Scan the same physical key to accept');
    if (handover.status !== TransferStatus.PENDING_TAKEOVER) fail(409, 'HANDOVER_NOT_PENDING', 'This handover is no longer pending');
    const now = new Date();
    if (handover.expiresAt <= now) {
      await expireLocked(tx, handover.id, now, input.meta);
      return { expired: true as const };
    }
    if (handover.approvalStatus === ApprovalStatus.PENDING) fail(409, 'APPROVAL_REQUIRED', 'Independent approval is required before takeover');
    if (handover.key.custodianId !== handover.senderId || handover.key.status !== KeyStatus.PENDING_HANDOVER) fail(409, 'CUSTODY_CONFLICT', 'Key custody changed before acceptance');
    const sender = await tx.user.findUniqueOrThrow({ where: { id: handover.senderId } });
    if (sender.status !== 'ACTIVE') fail(403, 'SENDER_NOT_ACTIVE', 'The initiating custodian is no longer active');
    const grant = await tx.keyAccessPermission.findUnique({ where: { userId_keyId: { userId: input.recipient.id, keyId: handover.keyId } } });
    if (!grant && (input.recipient.branchId !== handover.key.branchId || input.recipient.departmentId !== handover.key.departmentId)) {
      fail(403, 'RECIPIENT_NOT_AUTHORIZED', 'Your key access authorization has changed');
    }
    const durationSeconds = Math.max(0, Math.floor((now.getTime() - handover.initiatedAt.getTime()) / 1000));
    await tx.handover.update({ where: { id: handover.id }, data: { status: TransferStatus.COMPLETED, completedAt: now, durationSeconds } });
    await tx.keyAsset.update({ where: { id: handover.keyId }, data: { custodianId: input.recipient.id, status: KeyStatus.ASSIGNED, lastHandoverAt: now, version: { increment: 1 } } });
    await tx.custodyRecord.updateMany({ where: { keyId: handover.keyId, endedAt: null }, data: { endedAt: now } });
    await tx.custodyRecord.create({ data: { keyId: handover.keyId, userId: input.recipient.id, startedAt: now, handoverId: handover.id } });
    await notify(tx, [handover.senderId, handover.recipientId], 'Key takeover completed', `${input.recipient.fullName} accepted custody of ${handover.key.name}.`);
    await appendAudit(tx, { actorId: input.recipient.id, action: 'HANDOVER_COMPLETED', targetType: 'Handover', targetId: handover.id, before: { custodianId: handover.senderId, status: handover.status }, after: { custodianId: input.recipient.id, status: TransferStatus.COMPLETED, durationSeconds }, ...input.meta });
    const completed = await tx.handover.findUniqueOrThrow({ where: { id: handover.id }, include: handoverInclude });
    const key = await tx.keyAsset.findUniqueOrThrow({ where: { id: handover.keyId }, include: keyInclude });
    return { expired: false as const, handover: completed, key };
  });
  if (result.expired) fail(409, 'HANDOVER_EXPIRED', 'The five-minute acceptance window has expired');
  return result;
}

export async function cancelHandover(input: { handoverId: string; sender: User; reason: string; meta: ActionMeta }) {
  const pre = await prisma.handover.findUnique({ where: { id: input.handoverId }, select: { keyId: true } });
  if (!pre) fail(404, 'HANDOVER_NOT_FOUND', 'Handover not found');
  const result = await serializable(async (tx) => {
    await lockKey(tx, pre.keyId);
    const handover = await tx.handover.findUniqueOrThrow({ where: { id: input.handoverId }, include: { key: true } });
    if (handover.senderId !== input.sender.id) fail(403, 'NOT_SENDER', 'Only the initiating custodian may cancel');
    if (handover.status !== TransferStatus.PENDING_TAKEOVER) fail(409, 'HANDOVER_NOT_PENDING', 'This handover is no longer pending');
    const now = new Date();
    if (handover.expiresAt <= now) {
      await expireLocked(tx, handover.id, now, input.meta);
      return { expired: true as const };
    }
    await tx.handover.update({ where: { id: handover.id }, data: { status: TransferStatus.CANCELLED, cancelledAt: now, cancellationReason: input.reason } });
    await tx.keyAsset.update({ where: { id: handover.keyId }, data: { status: KeyStatus.ASSIGNED, version: { increment: 1 } } });
    await notify(tx, [handover.senderId, handover.recipientId], 'Key handover cancelled', `The handover of ${handover.key.name} was cancelled.`);
    await appendAudit(tx, { actorId: input.sender.id, action: 'HANDOVER_CANCELLED', targetType: 'Handover', targetId: handover.id, before: { status: handover.status }, after: { status: TransferStatus.CANCELLED }, reason: input.reason, ...input.meta });
    return { expired: false as const, handover: await tx.handover.findUniqueOrThrow({ where: { id: handover.id }, include: handoverInclude }) };
  });
  if (result.expired) fail(409, 'HANDOVER_EXPIRED', 'The five-minute acceptance window has expired');
  return result.handover;
}

export async function approveHandover(input: { handoverId: string; approver: User; reason: string | null; meta: ActionMeta }) {
  const pre = await prisma.handover.findUnique({ where: { id: input.handoverId }, select: { keyId: true } });
  if (!pre) fail(404, 'HANDOVER_NOT_FOUND', 'Handover not found');
  const result = await serializable(async (tx) => {
    await lockKey(tx, pre.keyId);
    const handover = await tx.handover.findUniqueOrThrow({ where: { id: input.handoverId }, include: { key: true } });
    if (handover.senderId === input.approver.id || handover.recipientId === input.approver.id) fail(403, 'MAKER_CHECKER_VIOLATION', 'An independent administrator must approve');
    if (handover.status !== TransferStatus.PENDING_TAKEOVER) fail(409, 'HANDOVER_NOT_PENDING', 'This handover is no longer pending');
    const now = new Date();
    if (handover.expiresAt <= now) {
      await expireLocked(tx, handover.id, now, input.meta);
      return { expired: true as const };
    }
    if (handover.approvalStatus !== ApprovalStatus.PENDING) fail(409, 'APPROVAL_NOT_PENDING', 'No approval is pending');
    await tx.handover.update({ where: { id: handover.id }, data: { approvalStatus: ApprovalStatus.APPROVED, approverId: input.approver.id, approvedAt: now, approvalReason: input.reason } });
    await notify(tx, [handover.senderId, handover.recipientId], 'Handover approved', `${handover.key.name} was approved for takeover. The original five-minute deadline still applies.`);
    await appendAudit(tx, { actorId: input.approver.id, action: 'HANDOVER_APPROVED', targetType: 'Handover', targetId: handover.id, before: { approvalStatus: handover.approvalStatus }, after: { approvalStatus: ApprovalStatus.APPROVED }, reason: input.reason, ...input.meta });
    return { expired: false as const, handover: await tx.handover.findUniqueOrThrow({ where: { id: handover.id }, include: handoverInclude }) };
  });
  if (result.expired) fail(409, 'HANDOVER_EXPIRED', 'The five-minute acceptance window has expired');
  return result.handover;
}
