import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export const userSelect = {
  id: true,
  fullName: true,
  staffNumber: true,
  role: true,
  status: true,
  branchId: true,
  departmentId: true,
  mfaEnabled: true,
  mustChangePassword: true,
  createdAt: true,
  branch: { select: { id: true, name: true, code: true } },
  department: { select: { id: true, name: true, branchId: true } },
} as const;

export const keyInclude = {
  branch: { select: { id: true, name: true, code: true } },
  department: { select: { id: true, name: true, branchId: true } },
  category: { select: { id: true, name: true } },
  custodian: { select: userSelect },
} as const;

export const handoverInclude = {
  key: { include: keyInclude },
  sender: { select: userSelect },
  recipient: { select: userSelect },
  approver: { select: userSelect },
} as const;
