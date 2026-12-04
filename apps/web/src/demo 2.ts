import type { AdminSummary, AuditRecord, Handover, KeyAsset, Notice, PublicMeta, User } from './types';

export const demoAccounts = {
  employee: { staffNumber: 'DEMOUSER', password: 'DemoUser123!' },
  admin: { staffNumber: 'DEMOADMIN', password: 'DemoAdmin123!' }
} as const;
export type DemoAccounts = typeof demoAccounts;

const branch = { id: 'demo-branch-hq', name: 'Head Office', code: 'HQ' };
const department = { id: 'demo-department-operations', name: 'Operations', branchId: branch.id, branch };
const categories = [
  { id: 'demo-category-vault', name: 'Vault' },
  { id: 'demo-category-access', name: 'Access' }
];

const employee: User = {
  id: 'demo-user-employee',
  fullName: 'Kavindi Perera',
  staffNumber: demoAccounts.employee.staffNumber,
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  branchId: branch.id,
  departmentId: department.id,
  branch,
  department,
  mfaEnabled: false
};

const administrator: User = {
  id: 'demo-user-admin',
  fullName: 'Nimal Fernando',
  staffNumber: demoAccounts.admin.staffNumber,
  role: 'ADMIN',
  status: 'ACTIVE',
  branchId: branch.id,
  departmentId: department.id,
  branch,
  department,
  mfaEnabled: true,
  mfaSetupRequired: false
};

const secondEmployee: User = {
  id: 'demo-user-second-employee',
  fullName: 'Amara Silva',
  staffNumber: 'DEMO002',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  branchId: branch.id,
  departmentId: department.id,
  branch,
  department
};

const pendingEmployee: User = {
  id: 'demo-user-pending',
  fullName: 'Sahan Jayawardena',
  staffNumber: 'DEMO003',
  role: 'EMPLOYEE',
  status: 'PENDING_APPROVAL',
  branchId: branch.id,
  departmentId: department.id,
  branch,
  department
};

const [vaultCategory, accessCategory] = categories;
const keys: KeyAsset[] = [
  {
    id: 'demo-key-vault',
    keyCode: 'KEY-HQ-001',
    name: 'Main Vault Key',
    referenceNumber: 'REF-001',
    description: 'Primary vault access key',
    status: 'ASSIGNED',
    branchId: branch.id,
    departmentId: department.id,
    categoryId: vaultCategory.id,
    custodianId: employee.id,
    requiresApproval: true,
    qrToken: 'DEMO-KEY-001',
    branch,
    department,
    category: vaultCategory,
    custodian: employee,
    lastHandoverAt: new Date(Date.now() - 3_600_000).toISOString()
  },
  {
    id: 'demo-key-server-room',
    keyCode: 'KEY-HQ-002',
    name: 'Server Room Key',
    referenceNumber: 'REF-002',
    status: 'ASSIGNED',
    branchId: branch.id,
    departmentId: department.id,
    categoryId: accessCategory.id,
    custodianId: secondEmployee.id,
    requiresApproval: false,
    qrToken: 'DEMO-KEY-002',
    branch,
    department,
    category: accessCategory,
    custodian: secondEmployee,
    lastHandoverAt: new Date(Date.now() - 86_400_000).toISOString()
  },
  {
    id: 'demo-key-archive',
    keyCode: 'KEY-HQ-003',
    name: 'Archive Room Key',
    referenceNumber: 'REF-003',
    status: 'UNASSIGNED',
    branchId: branch.id,
    departmentId: department.id,
    categoryId: accessCategory.id,
    requiresApproval: false,
    qrToken: 'DEMO-KEY-003',
    branch,
    department,
    category: accessCategory
  }
];

const handovers: Handover[] = [
  {
    id: 'demo-handover-pending',
    keyId: keys[0].id,
    senderId: secondEmployee.id,
    recipientId: employee.id,
    status: 'PENDING_TAKEOVER',
    approvalStatus: 'APPROVED',
    remarks: 'Demo pending handover',
    initiatedAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 240_000).toISOString(),
    key: { ...keys[0], custodianId: secondEmployee.id, custodian: secondEmployee },
    sender: secondEmployee,
    recipient: employee,
    approver: administrator
  },
  {
    id: 'demo-handover-completed',
    keyId: keys[1].id,
    senderId: employee.id,
    recipientId: secondEmployee.id,
    status: 'COMPLETED',
    initiatedAt: new Date(Date.now() - 86_400_000).toISOString(),
    expiresAt: new Date(Date.now() - 86_100_000).toISOString(),
    completedAt: new Date(Date.now() - 86_350_000).toISOString(),
    key: keys[1],
    sender: employee,
    recipient: secondEmployee
  },
  {
    id: 'demo-handover-expired',
    keyId: keys[2].id,
    senderId: secondEmployee.id,
    recipientId: employee.id,
    status: 'EXPIRED',
    initiatedAt: new Date(Date.now() - 172_800_000).toISOString(),
    expiresAt: new Date(Date.now() - 172_500_000).toISOString(),
    key: keys[2],
    sender: secondEmployee,
    recipient: employee
  }
];

const publicMeta: PublicMeta = { branches: [branch], departments: [department], categories };
const notifications: Notice[] = [
  {
    id: 'demo-notice-pending',
    title: 'Key handover awaiting you',
    message: 'A Main Vault Key handover request is waiting for your confirmation.',
    createdAt: new Date(Date.now() - 60_000).toISOString()
  },
  {
    id: 'demo-notice-completed',
    title: 'Handover recorded',
    message: 'Your recent key handover was recorded.',
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
    readAt: new Date(Date.now() - 80_000_000).toISOString()
  }
];

const summary: AdminSummary = {
  totalKeys: keys.length,
  activeEmployees: 2,
  assignedKeys: 2,
  unassignedKeys: 1,
  pendingHandovers: 1,
  completedToday: 1,
  expiredTransactions: 1,
  cancelledTransactions: 0,
  pendingApprovals: 1,
  overdueKeys: 0,
  lostKeys: 0
};

const audit: AuditRecord[] = [
  {
    id: 'demo-audit-handover',
    action: 'HANDOVER_COMPLETED',
    actor: employee,
    actorId: employee.id,
    keyId: keys[1].id,
    handoverId: handovers[1].id,
    previousValue: { custodian: employee.fullName },
    newValue: { custodian: secondEmployee.fullName },
    reason: 'Scheduled key handover',
    ipAddress: 'Demo data',
    createdAt: handovers[1].completedAt!
  },
  {
    id: 'demo-audit-key',
    action: 'KEY_REGISTERED',
    actor: administrator,
    actorId: administrator.id,
    keyId: keys[0].id,
    reason: 'Initial demo inventory',
    createdAt: new Date(Date.now() - 7 * 86_400_000).toISOString()
  }
];

export function getDemoUser(staffNumber: string, password: string): User | null {
  if (staffNumber === demoAccounts.employee.staffNumber && password === demoAccounts.employee.password) return employee;
  if (staffNumber === demoAccounts.admin.staffNumber && password === demoAccounts.admin.password) return administrator;
  return null;
}

export function getDemoUserById(id: string | null): User | null {
  if (id === employee.id) return employee;
  if (id === administrator.id) return administrator;
  return null;
}

export function demoData(path: string, user: User): unknown {
  const url = new URL(path, window.location.origin);
  const employeeList = [employee, secondEmployee, pendingEmployee];

  if (url.pathname === '/meta/public') return publicMeta;
  if (url.pathname === '/keys') return { keys: keys.map(({ qrToken: _qrToken, ...key }) => key) };
  if (url.pathname === '/handovers') {
    return { handovers: user.role === 'ADMIN' ? handovers : handovers.filter((item) => item.senderId === user.id || item.recipientId === user.id) };
  }
  if (url.pathname === '/notifications') return { notifications };
  if (url.pathname === '/admin/summary') {
    return { summary, recentHandovers: handovers.slice(0, 3), weeklyActivity: Array.from({ length: 7 }, (_, index) => ({ day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index], completed: index === 4 ? 3 : index === 1 ? 1 : 0, expired: index === 2 ? 1 : 0 })) };
  }
  if (url.pathname === '/admin/employees') return { employees: employeeList };
  if (url.pathname === '/admin/key-access') {
    return { grants: [{ id: 'demo-grant-1', keyId: keys[0].id, userId: secondEmployee.id, user: secondEmployee, key: { id: keys[0].id, keyCode: keys[0].keyCode, name: keys[0].name } }] };
  }
  if (url.pathname === '/admin/audit') return { audit };
  if (url.pathname === '/admin/settings') {
    return { settings: { handoverWindowSeconds: 300, sessionTimeoutMinutes: 30, reminderThresholdSeconds: 60, maxLoginFailures: 5 } };
  }
  if (url.pathname === '/admin/analytics') {
    const period = url.searchParams.get('period') || 'weekly';
    const trend = Array.from({ length: 12 }, (_, index) => ({
      bucket: period === 'monthly' ? `2026-${String(index + 1).padStart(2, '0')}` : `2026-${String(index + 1).padStart(2, '0')}-01`,
      completed: index % 4 === 1 ? 3 : index % 3 === 0 ? 1 : 0,
      expired: index % 5 === 2 ? 1 : 0
    }));
    return {
      period,
      from: new Date(Date.now() - 90 * 86_400_000).toISOString(),
      generatedAt: new Date().toISOString(),
      truncated: false,
      totals: { completed: 18, expired: 4, averageDurationSeconds: 94, currentCustody: 2 },
      trend,
      branches: [{ id: branch.id, name: branch.name, count: 18 }],
      departments: [{ id: department.id, name: department.name, count: 18 }],
      keys: [{ id: keys[0].id, name: keys[0].name, keyCode: keys[0].keyCode, count: 8 }],
      employees: [{ id: employee.id, name: employee.fullName, staffNumber: employee.staffNumber, count: 1 }]
    };
  }
  if (url.pathname.startsWith('/keys/scan/')) {
    const token = decodeURIComponent(url.pathname.slice('/keys/scan/'.length));
    const key = keys.find((item) => item.qrToken === token || item.keyCode === token);
    if (key) return { key, availableAction: key.custodianId === user.id ? 'handover' : 'none', pendingHandover: null };
  }
  if (/^\/keys\/[^/]+\/eligible-recipients$/.test(url.pathname)) {
    return { employees: employeeList.filter((item) => item.status === 'ACTIVE' && item.id !== user.id) };
  }
  if (url.pathname === '/admin/reports/json') return { rows: audit, generatedAt: new Date().toISOString() };

  throw new Error(`No demo response is defined for ${url.pathname}.`);
}

export const demoEmployees = [employee, secondEmployee, pendingEmployee];
