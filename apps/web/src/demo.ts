import type { AdminSummary, AuditRecord, Handover, KeyAsset, Notice, PublicMeta, User } from './types';

export const demoAccounts = {
  sender: { staffNumber: 'DEMOUSER', password: 'DemoUser123!' },
  recipient: { staffNumber: 'DEMO002', password: 'DemoReceiver123!' },
  admin: { staffNumber: 'DEMOADMIN', password: 'DemoAdmin123!' }
} as const;
export type DemoAccounts = typeof demoAccounts;

const demoStateStorageKey = 'bkms-demo-state-v1';
const branch = { id: 'demo-branch-hq', name: 'Head Office', code: 'HQ' };
const department = { id: 'demo-department-operations', name: 'Operations', branchId: branch.id, branch };
const categories = [
  { id: 'demo-category-vault', name: 'Vault' },
  { id: 'demo-category-access', name: 'Access' }
];

const sender: User = {
  id: 'demo-user-employee',
  fullName: 'Kavindi Perera',
  staffNumber: demoAccounts.sender.staffNumber,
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

const recipient: User = {
  id: 'demo-user-second-employee',
  fullName: 'Amara Silva',
  staffNumber: demoAccounts.recipient.staffNumber,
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

const employees = [sender, recipient, pendingEmployee];
const users = [...employees, administrator];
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
    custodianId: sender.id,
    requiresApproval: false,
    qrToken: 'DEMO-KEY-001',
    branch,
    department,
    category: vaultCategory,
    custodian: sender,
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
    custodianId: recipient.id,
    requiresApproval: false,
    qrToken: 'DEMO-KEY-002',
    branch,
    department,
    category: accessCategory,
    custodian: recipient,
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

type DemoHandover = Pick<Handover,
  'id' | 'keyId' | 'senderId' | 'recipientId' | 'status' | 'approvalStatus' |
  'remarks' | 'expiresAt' | 'initiatedAt' | 'completedAt' | 'cancelledAt' | 'cancellationReason'
>;
type DemoState = {
  keyCustodians: Record<string, string | null>;
  handovers: DemoHandover[];
  audit: AuditRecord[];
};

const initialHandovers: DemoHandover[] = [
  {
    id: 'demo-handover-completed',
    keyId: keys[1].id,
    senderId: sender.id,
    recipientId: recipient.id,
    status: 'COMPLETED',
    initiatedAt: new Date(Date.now() - 86_400_000).toISOString(),
    expiresAt: new Date(Date.now() - 86_100_000).toISOString(),
    completedAt: new Date(Date.now() - 86_350_000).toISOString()
  },
  {
    id: 'demo-handover-expired',
    keyId: keys[2].id,
    senderId: recipient.id,
    recipientId: sender.id,
    status: 'EXPIRED',
    initiatedAt: new Date(Date.now() - 172_800_000).toISOString(),
    expiresAt: new Date(Date.now() - 172_500_000).toISOString()
  }
];

const initialAudit: AuditRecord[] = [
  {
    id: 'demo-audit-handover',
    action: 'HANDOVER_COMPLETED',
    actor: sender,
    actorId: sender.id,
    keyId: keys[1].id,
    handoverId: initialHandovers[0].id,
    previousValue: { custodian: sender.fullName },
    newValue: { custodian: recipient.fullName },
    reason: 'Scheduled key handover',
    ipAddress: 'Demo data',
    createdAt: initialHandovers[0].completedAt!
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

const publicMeta: PublicMeta = { branches: [branch], departments: [department], categories };

function initialState(): DemoState {
  return {
    keyCustodians: Object.fromEntries(keys.map((key) => [key.id, key.custodianId || null])),
    handovers: initialHandovers.map((handover) => ({ ...handover })),
    audit: initialAudit.map((item) => ({ ...item }))
  };
}

function loadState(): DemoState {
  const saved = localStorage.getItem(demoStateStorageKey);
  if (!saved) return initialState();

  const parsed: unknown = JSON.parse(saved);
  if (!parsed || typeof parsed !== 'object' || !('keyCustodians' in parsed) || !('handovers' in parsed) || !('audit' in parsed)) {
    throw new Error('Demo data is invalid. Use Reset demo to start over.');
  }
  const state = parsed as DemoState;
  if (!state.keyCustodians || !Array.isArray(state.handovers) || !Array.isArray(state.audit)) {
    throw new Error('Demo data is invalid. Use Reset demo to start over.');
  }
  return state;
}

function saveState(state: DemoState) {
  localStorage.setItem(demoStateStorageKey, JSON.stringify(state));
}

export function resetDemoState() {
  localStorage.removeItem(demoStateStorageKey);
}

function getUser(id: string | null | undefined) {
  return users.find((user) => user.id === id) || null;
}

function handoverView(record: DemoHandover, state: DemoState): Handover {
  return {
    ...record,
    key: keyView(record.keyId, state, false),
    sender: getUser(record.senderId) || undefined,
    recipient: getUser(record.recipientId) || undefined,
    approver: null
  };
}

function keyView(keyId: string, state: DemoState, includePending = true): KeyAsset {
  const base = keys.find((item) => item.id === keyId);
  if (!base) throw new Error('Demo key was not found.');
  const { qrToken: _qrToken, ...visibleBase } = base;
  const custodianId = Object.prototype.hasOwnProperty.call(state.keyCustodians, keyId)
    ? state.keyCustodians[keyId]
    : base.custodianId || null;
  const pending = state.handovers.find((item) => item.keyId === keyId && item.status === 'PENDING_TAKEOVER');

  return {
    ...visibleBase,
    custodianId,
    custodian: getUser(custodianId),
    status: pending ? 'PENDING_HANDOVER' : custodianId ? 'ASSIGNED' : 'UNASSIGNED',
    pendingHandover: includePending && pending ? handoverView(pending, state) : null
  };
}

function expirePendingHandovers(state: DemoState) {
  const now = Date.now();
  let changed = false;
  for (const handover of state.handovers) {
    if (handover.status === 'PENDING_TAKEOVER' && Date.parse(handover.expiresAt) <= now) {
      handover.status = 'EXPIRED';
      changed = true;
    }
  }
  if (changed) saveState(state);
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid demo handover request.');
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

export function getDemoUser(staffNumber: string, password: string): User | null {
  if (staffNumber === demoAccounts.sender.staffNumber && password === demoAccounts.sender.password) return sender;
  if (staffNumber === demoAccounts.recipient.staffNumber && password === demoAccounts.recipient.password) return recipient;
  if (staffNumber === demoAccounts.admin.staffNumber && password === demoAccounts.admin.password) return administrator;
  return null;
}

export function getDemoUserById(id: string | null): User | null {
  return users.find((user) => user.id === id) || null;
}

export function demoData(path: string, user: User | null): unknown {
  const url = new URL(path, window.location.origin);
  const state = loadState();
  expirePendingHandovers(state);
  if (url.pathname === '/meta/public') return publicMeta;
  if (!user) throw new Error('Sign in with a demo account to continue.');

  const handoverRecords = [...state.handovers].sort((a, b) => Date.parse(b.initiatedAt) - Date.parse(a.initiatedAt));
  const handovers = handoverRecords.map((record) => handoverView(record, state));
  const currentKeys = keys.map((key) => keyView(key.id, state));

  if (url.pathname === '/keys') return { keys: currentKeys };
  if (url.pathname === '/handovers') {
    return { handovers: user.role === 'ADMIN' ? handovers : handovers.filter((item) => item.senderId === user.id || item.recipientId === user.id) };
  }
  if (url.pathname === '/notifications') {
    const pending = handoverRecords.find((item) => item.status === 'PENDING_TAKEOVER' && item.recipientId === user.id);
    const notifications: Notice[] = pending ? [{
      id: `demo-notice-${pending.id}`,
      title: 'Key handover awaiting you',
      message: `A ${keys.find((key) => key.id === pending.keyId)?.name || 'key'} handover request is waiting for your confirmation.`,
      createdAt: pending.initiatedAt
    }] : [{
      id: 'demo-notice-welcome',
      title: 'Welcome to the BKMS demo',
      message: 'Sample notifications appear here during the demo.',
      createdAt: new Date(Date.now() - 86_400_000).toISOString(),
      readAt: new Date(Date.now() - 80_000_000).toISOString()
    }];
    return { notifications };
  }
  if (url.pathname === '/admin/summary') {
    const today = new Date().toISOString().slice(0, 10);
    const assignedKeys = Object.values(state.keyCustodians).filter(Boolean).length;
    const summary: AdminSummary = {
      totalKeys: keys.length,
      activeEmployees: 2,
      assignedKeys,
      unassignedKeys: keys.length - assignedKeys,
      pendingHandovers: state.handovers.filter((item) => item.status === 'PENDING_TAKEOVER').length,
      completedToday: state.handovers.filter((item) => item.status === 'COMPLETED' && item.completedAt?.slice(0, 10) === today).length,
      expiredTransactions: state.handovers.filter((item) => item.status === 'EXPIRED').length,
      cancelledTransactions: state.handovers.filter((item) => item.status === 'CANCELLED').length,
      pendingApprovals: 1,
      overdueKeys: 0,
      lostKeys: 0
    };
    return {
      summary,
      recentHandovers: handovers.slice(0, 3),
      weeklyActivity: Array.from({ length: 7 }, (_, index) => ({
        day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index],
        completed: index === 4 ? 3 : index === 1 ? 1 : 0,
        expired: index === 2 ? 1 : 0
      }))
    };
  }
  if (url.pathname === '/admin/employees') return { employees };
  if (url.pathname === '/admin/key-access') {
    return { grants: [{ id: 'demo-grant-1', keyId: keys[0].id, userId: recipient.id, user: recipient, key: { id: keys[0].id, keyCode: keys[0].keyCode, name: keys[0].name } }] };
  }
  if (url.pathname === '/admin/audit') return { audit: [...state.audit].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) };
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
      employees: [{ id: sender.id, name: sender.fullName, staffNumber: sender.staffNumber, count: 1 }]
    };
  }
  if (url.pathname.startsWith('/keys/scan/')) {
    const token = decodeURIComponent(url.pathname.slice('/keys/scan/'.length));
    const baseKey = keys.find((item) => item.qrToken === token || item.keyCode === token);
    if (!baseKey) throw new Error('This QR code is not part of the demo.');
    const key = keyView(baseKey.id, state);
    const pending = state.handovers.find((item) => item.keyId === key.id && item.status === 'PENDING_TAKEOVER');
    const availableAction = pending
      ? pending.recipientId === user.id ? 'takeover' : 'none'
      : state.keyCustodians[key.id] === user.id ? 'handover' : 'none';
    return { key, availableAction, pendingHandover: pending ? handoverView(pending, state) : null };
  }
  const eligibleMatch = /^\/keys\/([^/]+)\/eligible-recipients$/.exec(url.pathname);
  if (eligibleMatch) {
    if (!keys.some((key) => key.id === decodeURIComponent(eligibleMatch[1]))) throw new Error('Demo key was not found.');
    return { employees: employees.filter((item) => item.status === 'ACTIVE' && item.id !== user.id) };
  }
  if (url.pathname === '/admin/reports' && url.searchParams.get('format') === 'json') {
    return { rows: state.audit, generatedAt: new Date().toISOString() };
  }

  throw new Error(`No demo response is defined for ${url.pathname}.`);
}

export function demoMutation(path: string, user: User, body: unknown): unknown {
  const input = asObject(body);
  const state = loadState();
  expirePendingHandovers(state);

  if (path === '/handovers') {
    if (user.role !== 'EMPLOYEE') throw new Error('Only employee demo accounts can initiate a handover.');
    const keyId = requiredString(input.keyId, 'Key');
    const recipientId = requiredString(input.recipientId, 'Receiving employee');
    const scanToken = requiredString(input.scanToken, 'QR code');
    const key = keys.find((item) => item.id === keyId);
    if (!key || key.qrToken !== scanToken) throw new Error('Scan a valid demo key before starting a handover.');
    if (state.keyCustodians[keyId] !== user.id) throw new Error('Only the current custodian can hand over this demo key.');
    if (state.handovers.some((item) => item.keyId === keyId && item.status === 'PENDING_TAKEOVER')) throw new Error('This demo key already has a pending handover.');
    const nextUser = employees.find((item) => item.id === recipientId && item.status === 'ACTIVE');
    if (!nextUser || nextUser.id === user.id) throw new Error('Choose another active employee demo account.');

    const initiatedAt = new Date();
    const record: DemoHandover = {
      id: `demo-handover-${crypto.randomUUID()}`,
      keyId,
      senderId: user.id,
      recipientId: nextUser.id,
      status: 'PENDING_TAKEOVER',
      remarks: typeof input.remarks === 'string' ? input.remarks.trim() : null,
      initiatedAt: initiatedAt.toISOString(),
      expiresAt: new Date(initiatedAt.getTime() + 300_000).toISOString(),
      approvalStatus: null
    };
    state.handovers.push(record);
    state.audit.push({
      id: `demo-audit-${record.id}-started`,
      action: 'HANDOVER_INITIATED',
      actor: user,
      actorId: user.id,
      keyId,
      handoverId: record.id,
      reason: record.remarks || 'Frontend demo handover',
      ipAddress: 'Demo data',
      createdAt: record.initiatedAt
    });
    saveState(state);
    return { handover: handoverView(record, state) };
  }

  const acceptMatch = /^\/handovers\/([^/]+)\/accept$/.exec(path);
  if (acceptMatch) {
    if (user.role !== 'EMPLOYEE') throw new Error('Only employee demo accounts can accept a handover.');
    const record = state.handovers.find((item) => item.id === decodeURIComponent(acceptMatch[1]));
    if (!record || record.status !== 'PENDING_TAKEOVER') throw new Error('This demo handover is no longer pending.');
    if (record.recipientId !== user.id) throw new Error('This demo handover is addressed to another employee.');
    const inputToken = requiredString(input.scanToken, 'QR code');
    const key = keys.find((item) => item.id === record.keyId);
    if (!key || key.qrToken !== inputToken) throw new Error('Scan the same demo key QR code to accept this handover.');
    if (input.confirmedPhysicalExchange !== true) throw new Error('Confirm the physical key exchange before accepting.');
    if (Date.parse(record.expiresAt) <= Date.now()) {
      record.status = 'EXPIRED';
      saveState(state);
      throw new Error('This demo handover has expired. Start a new one.');
    }
    if (state.keyCustodians[record.keyId] !== record.senderId) throw new Error('The demo key is no longer with the recorded sender.');

    record.status = 'COMPLETED';
    record.completedAt = new Date().toISOString();
    state.keyCustodians[record.keyId] = user.id;
    state.audit.push({
      id: `demo-audit-${record.id}-accepted`,
      action: 'HANDOVER_COMPLETED',
      actor: user,
      actorId: user.id,
      keyId: record.keyId,
      handoverId: record.id,
      previousValue: { custodian: getUser(record.senderId)?.fullName || record.senderId },
      newValue: { custodian: user.fullName },
      reason: 'Frontend demo handover accepted',
      ipAddress: 'Demo data',
      createdAt: record.completedAt
    });
    saveState(state);
    return { handover: handoverView(record, state) };
  }

  throw new Error('The demo supports starting and accepting handovers only. Other changes are not saved.');
}
