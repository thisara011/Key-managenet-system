import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/security.js';

const prisma = new PrismaClient();

async function main() {
  const staffNumber = process.env.SEED_ADMIN_STAFF;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!staffNumber || !password) throw new Error('SEED_ADMIN_STAFF and SEED_ADMIN_PASSWORD are required');
  if (password.length < 12 || password.length > 128 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    throw new Error('Seed admin password must have 12–128 characters, upper and lower case letters, a number, and a symbol');
  }
  const branch = await prisma.branch.upsert({ where: { code: 'HQ' }, update: {}, create: { code: 'HQ', name: 'Head Office' } });
  const department = await prisma.department.upsert({ where: { branchId_name: { branchId: branch.id, name: 'Operations' } }, update: {}, create: { branchId: branch.id, name: 'Operations' } });
  for (const name of ['Vault Key', 'Cash Deposit Key', 'Safe Deposit Locker Key', 'ATM Key', 'Strong Room Key', 'Branch Entrance Key', 'Cash Safe Key', 'Other Key']) {
    await prisma.keyCategory.upsert({ where: { name }, update: {}, create: { name } });
  }
  await prisma.systemSetting.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  const exists = await prisma.user.findUnique({ where: { staffNumber: staffNumber.toUpperCase() } });
  if (!exists) {
    await prisma.user.create({ data: { fullName: process.env.SEED_ADMIN_NAME ?? 'System Administrator', staffNumber: staffNumber.toUpperCase(), passwordHash: await hashPassword(password), role: 'ADMIN', status: 'ACTIVE', branchId: branch.id, departmentId: department.id } });
  }
  console.log('Seed completed. Sign in as the admin and enroll MFA before administration.');
}

main().finally(async () => prisma.$disconnect());
