import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, newToken } from '../src/security.js';

if (process.env.NODE_ENV === 'production' || process.env.BKMS_ALLOW_DEMO_SEED !== '1') {
  throw new Error('Demo seed requires BKMS_ALLOW_DEMO_SEED=1 and non-production mode');
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const databaseName = new URL(process.env.DATABASE_URL).pathname.slice(1);
if (!/(^|[_-])(dev|test|demo)($|[_-])/i.test(databaseName)) {
  throw new Error('Demo seed requires a database name containing dev, test, or demo');
}

const prisma = new PrismaClient();

async function main() {
  const branch = await prisma.branch.upsert({ where: { code: 'DEMO' }, update: {}, create: { code: 'DEMO', name: 'Demo Branch' } });
  const department = await prisma.department.upsert({ where: { branchId_name: { branchId: branch.id, name: 'Operations' } }, update: {}, create: { branchId: branch.id, name: 'Operations' } });
  const passwordHash = await hashPassword('DemoOnlyPassword123!');
  const staff = [
    { staffNumber: 'DEMO1001', fullName: 'Asha Perera' },
    { staffNumber: 'DEMO1002', fullName: 'Nimal Fernando' },
    { staffNumber: 'DEMO1003', fullName: 'Sana Jayasinghe' },
  ];
  const employees: Array<{ id: string }> = [];
  for (const item of staff) {
    employees.push(await prisma.user.upsert({ where: { staffNumber: item.staffNumber }, update: {}, create: { ...item, passwordHash, role: 'EMPLOYEE', status: 'ACTIVE', branchId: branch.id, departmentId: department.id } }));
  }
  const samples = [
    { keyCode: 'DEMO-VAULT-01', name: 'Demo Vault Key', category: 'Vault Key', custodianId: employees[0]!.id, requiresApproval: true },
    { keyCode: 'DEMO-ATM-01', name: 'Demo ATM Key', category: 'ATM Key', custodianId: employees[1]!.id, requiresApproval: false },
    { keyCode: 'DEMO-ENTRANCE-01', name: 'Demo Entrance Key', category: 'Branch Entrance Key', custodianId: employees[2]!.id, requiresApproval: false },
  ];
  for (const sample of samples) {
    const category = await prisma.keyCategory.upsert({ where: { name: sample.category }, update: {}, create: { name: sample.category } });
    const key = await prisma.keyAsset.upsert({ where: { keyCode: sample.keyCode }, update: {}, create: { keyCode: sample.keyCode, name: sample.name, referenceNumber: `${sample.keyCode}-REF`, qrToken: newToken(24), branchId: branch.id, departmentId: department.id, categoryId: category.id, custodianId: sample.custodianId, status: 'ASSIGNED', requiresApproval: sample.requiresApproval } });
    if (!await prisma.custodyRecord.findFirst({ where: { keyId: key.id, endedAt: null } })) {
      await prisma.custodyRecord.create({ data: { keyId: key.id, userId: sample.custodianId } });
    }
  }
  console.log('Demo data created: DEMO1001, DEMO1002, DEMO1003. Password: DemoOnlyPassword123!');
}

main().finally(async () => prisma.$disconnect());
