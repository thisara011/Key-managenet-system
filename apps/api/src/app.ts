import express, { type ErrorRequestHandler } from 'express';
import { Prisma, type TransferStatus } from '@prisma/client';
import { adminRouter } from './admin.js';
import { appendAudit } from './audit.js';
import { authRouter, cookieToken } from './auth.js';
import { prisma, handoverInclude } from './db.js';
import { acceptHandover, approveHandover, cancelHandover, expireDueHandovers, initiateHandover } from './handovers.js';
import { asyncRoute, clientMeta, fail, HttpError, optionalString, requireAdmin, requireUser, requiredString } from './http.js';
import { keyRouter, normalizeScanToken, visibleKey } from './keys.js';
import { sessionHash } from './security.js';

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173';
  if (req.get('origin') === origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(req.get('origin') === origin ? 204 : 403);
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('origin') !== origin) {
    next(new HttpError(403, 'INVALID_ORIGIN', 'Request origin is not authorized'));
    return;
  }
  next();
});

app.use((req, _res, next) => {
  void (async () => {
    const token = cookieToken(req.get('cookie'));
    if (token) {
      const session = await prisma.session.findUnique({ where: { tokenHash: sessionHash(token) }, include: { user: true } });
      if (session && session.expiresAt > new Date() && session.user.status === 'ACTIVE') {
        req.authUser = session.user;
        req.sessionId = session.id;
      }
    }
    next();
  })().catch(next);
});

app.get('/api/health', asyncRoute(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
}));
app.use('/api/auth', authRouter);

app.get('/api/meta/public', asyncRoute(async (_req, res) => {
  const [branches, departments, categories] = await Promise.all([
    prisma.branch.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } }),
    prisma.department.findMany({ select: { id: true, name: true, branchId: true }, orderBy: { name: 'asc' } }),
    prisma.keyCategory.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  res.json({ branches, departments, categories });
}));

app.use('/api/keys', keyRouter);

app.get('/api/handovers', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const where: Prisma.HandoverWhereInput = user.role === 'ADMIN' ? {} : { OR: [{ senderId: user.id }, { recipientId: user.id }] };
  if (typeof req.query.status === 'string' && ['PENDING_TAKEOVER', 'COMPLETED', 'EXPIRED', 'CANCELLED'].includes(req.query.status)) where.status = req.query.status as TransferStatus;
  if (typeof req.query.keyId === 'string') where.keyId = req.query.keyId;
  if (user.role === 'EMPLOYEE' && req.query.direction === 'incoming') where.AND = [{ recipientId: user.id }];
  if (user.role === 'EMPLOYEE' && req.query.direction === 'outgoing') where.AND = [{ senderId: user.id }];
  if (typeof req.query.from === 'string' || typeof req.query.to === 'string') {
    const from = typeof req.query.from === 'string' ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === 'string' ? new Date(req.query.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) fail(400, 'INVALID_DATE', 'Invalid history date');
    where.initiatedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  }
  const handovers = await prisma.handover.findMany({ where, include: handoverInclude, orderBy: { initiatedAt: 'desc' }, take: 500 });
  res.json({ handovers: handovers.map((item) => ({ ...item, key: visibleKey(item.key, user) })) });
}));

app.post('/api/handovers', asyncRoute(async (req, res) => {
  const sender = requireUser(req);
  if (sender.role !== 'EMPLOYEE') fail(403, 'EMPLOYEE_REQUIRED', 'Only employee custodians can initiate handovers');
  const keyId = requiredString(req.body.keyId, 'Key ID', 50);
  const recipientId = requiredString(req.body.recipientId, 'Recipient ID', 50);
  const scanToken = normalizeScanToken(req.body.scanToken);
  const remarks = optionalString(req.body.remarks, 1000);
  const handover = await initiateHandover({ keyId, recipientId, scanToken, remarks, sender, meta: clientMeta(req) });
  res.status(201).json({ handover: { ...handover, key: visibleKey(handover.key, sender) } });
}));

app.post('/api/handovers/:id/accept', asyncRoute(async (req, res) => {
  const recipient = requireUser(req);
  if (recipient.role !== 'EMPLOYEE') fail(403, 'EMPLOYEE_REQUIRED', 'Only the designated employee can accept');
  if (req.body.confirmedPhysicalExchange !== true) fail(400, 'PHYSICAL_RECEIPT_REQUIRED', 'Confirm that you physically received the key');
  const scanToken = normalizeScanToken(req.body.scanToken);
  const result = await acceptHandover({ handoverId: requiredString(req.params.id, 'Handover ID', 50), scanToken, recipient, meta: clientMeta(req) });
  res.json({ handover: { ...result.handover, key: visibleKey(result.handover.key, recipient) }, key: visibleKey(result.key, recipient) });
}));

app.post('/api/handovers/:id/cancel', asyncRoute(async (req, res) => {
  const sender = requireUser(req);
  if (sender.role !== 'EMPLOYEE') fail(403, 'EMPLOYEE_REQUIRED', 'Only the initiating employee can cancel');
  const reason = requiredString(req.body.reason, 'Cancellation reason', 500);
  const handover = await cancelHandover({ handoverId: requiredString(req.params.id, 'Handover ID', 50), sender, reason, meta: clientMeta(req) });
  res.json({ handover: { ...handover, key: visibleKey(handover.key, sender) } });
}));

app.post('/api/handovers/:id/approve', asyncRoute(async (req, res) => {
  const approver = requireAdmin(req);
  const reason = optionalString(req.body.reason, 500);
  const handover = await approveHandover({ handoverId: requiredString(req.params.id, 'Handover ID', 50), approver, reason, meta: clientMeta(req) });
  res.json({ handover });
}));

app.get('/api/notifications', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const notifications = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json({ notifications });
}));

app.post('/api/notifications/:id/read', asyncRoute(async (req, res) => {
  const user = requireUser(req);
  const notification = await prisma.notification.findFirst({ where: { id: req.params.id, userId: user.id } });
  if (!notification) fail(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
  const updated = await prisma.notification.update({ where: { id: notification.id }, data: { readAt: notification.readAt ?? new Date() } });
  res.json({ notification: updated });
}));

app.get('/api/admin/events', (req, res, next) => {
  try {
    const admin = requireAdmin(req);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Cache-Control', 'no-store');
    res.flushHeaders();
    const tick = async () => {
      const session = req.sessionId ? await prisma.session.findUnique({ where: { id: req.sessionId }, include: { user: true } }) : null;
      if (!session || session.expiresAt <= new Date() || session.user.status !== 'ACTIVE' || session.user.role !== 'ADMIN' || !session.user.mfaEnabled || session.user.id !== admin.id) {
        res.end();
        return;
      }
      res.write(`event: refresh\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
    };
    void tick().catch(() => res.end());
    const interval = setInterval(() => { void tick().catch(() => res.end()); }, 10_000);
    req.on('close', () => clearInterval(interval));
  } catch (error) {
    next(error);
  }
});

app.use('/api/admin', adminRouter);

app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found')));

const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof HttpError) {
    const respond = () => res.status(error.status).json({ error: error.code, message: error.message });
    if (error.status === 403 && req.authUser && (req.path.startsWith('/api/handovers') || req.path.startsWith('/api/keys'))) {
      void prisma.$transaction(async (tx) => {
        const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
        if (admins.length) await tx.notification.createMany({ data: admins.map((admin) => ({ userId: admin.id, title: 'Unauthorized key action', message: `${req.authUser!.staffNumber} was denied a key action (${error.code}).` })) });
        await appendAudit(tx, { actorId: req.authUser!.id, action: 'UNAUTHORIZED_KEY_ACTION', targetType: 'SecurityEvent', after: { method: req.method, resource: req.path.split('/').slice(0, 3).join('/'), denialCode: error.code }, ...clientMeta(req) });
      }).catch((auditError) => console.error('Could not record access denial', auditError)).finally(respond);
      return;
    }
    respond();
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      res.status(409).json({ error: 'DUPLICATE_VALUE', message: 'A record with this unique value already exists' });
      return;
    }
    if (error.code === 'P2025') {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Record not found' });
      return;
    }
    if (error.code === 'P2034') {
      res.status(409).json({ error: 'CONCURRENT_CHANGE', message: 'Another transaction changed this record. Retry the action.' });
      return;
    }
  }
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'INVALID_JSON', message: 'Invalid JSON request body' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
};
app.use(errorHandler);
