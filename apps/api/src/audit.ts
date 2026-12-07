import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';

export interface AuditInput {
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

// The singleton row is locked before reading its previous hash. Every write is
// serialized into one chain and committed with the business mutation.
export async function appendAudit(tx: Prisma.TransactionClient, input: AuditInput): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(89374120)`;
  await tx.auditChain.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  const chain = await tx.auditChain.findUniqueOrThrow({ where: { id: 1 } });
  const createdAt = new Date();
  const record = {
    actorId: input.actorId ?? null,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    beforeJson: input.before === undefined ? null : JSON.stringify(input.before),
    afterJson: input.after === undefined ? null : JSON.stringify(input.after),
    reason: input.reason ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    prevHash: chain.lastHash,
    createdAt,
  };
  const hash = createHash('sha256').update(JSON.stringify({ ...record, createdAt: createdAt.toISOString() })).digest('hex');
  await tx.auditLog.create({ data: { ...record, hash } });
  await tx.auditChain.update({ where: { id: 1 }, data: { lastHash: hash } });
}
