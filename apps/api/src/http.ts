import type { NextFunction, Request, Response } from 'express';
import type { User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      authUser?: User;
      sessionId?: string;
    }
  }
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message);
}

export function requiredString(value: unknown, name: string, maxLength = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    fail(400, 'VALIDATION_ERROR', `${name} is required and must be at most ${maxLength} characters`);
  }
  return value.trim();
}

export function optionalString(value: unknown, maxLength = 2000): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > maxLength) fail(400, 'VALIDATION_ERROR', `Text must be at most ${maxLength} characters`);
  return value.trim() || null;
}

export function asyncRoute(handler: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

export function requireUser(req: Request): User {
  if (!req.authUser) fail(401, 'UNAUTHENTICATED', 'Sign in to continue');
  if (req.authUser.mustChangePassword && req.originalUrl !== '/api/auth/password/change') {
    fail(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your temporary password before continuing');
  }
  return req.authUser;
}

export function requireAdmin(req: Request): User {
  const user = requireUser(req);
  if (user.role !== 'ADMIN') fail(403, 'FORBIDDEN', 'Administrator access required');
  if (!user.mfaEnabled) fail(403, 'MFA_SETUP_REQUIRED', 'Set up multi-factor authentication to continue');
  return user;
}

export function clientMeta(req: Request) {
  return { ipAddress: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 500) ?? null };
}
