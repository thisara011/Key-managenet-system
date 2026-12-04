export type Role = 'ADMIN' | 'EMPLOYEE';
export type AccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED';
export type HandoverStatus = 'PENDING_TAKEOVER' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED';

export interface Branch { id: string; name: string; code: string }
export interface Department { id: string; name: string; branchId: string; branch?: Branch }
export interface Category { id: string; name: string }

export interface User {
  id: string;
  fullName: string;
  staffNumber: string;
  role: Role;
  status: AccountStatus;
  branchId?: string | null;
  departmentId?: string | null;
  branch?: Branch | null;
  department?: Department | null;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  mustChangePassword?: boolean;
  createdAt?: string;
}

export interface KeyAsset {
  id: string;
  keyCode: string;
  name: string;
  referenceNumber: string;
  description?: string | null;
  status: string;
  branchId: string;
  departmentId: string;
  categoryId: string;
  custodianId?: string | null;
  requiresApproval: boolean;
  qrToken?: string;
  branch?: Branch;
  department?: Department;
  category?: Category;
  custodian?: User | null;
  pendingHandover?: Handover | null;
  lastHandoverAt?: string | null;
}

export interface Handover {
  id: string;
  keyId: string;
  senderId: string;
  recipientId: string;
  status: HandoverStatus;
  approvalStatus?: string | null;
  remarks?: string | null;
  expiresAt: string;
  initiatedAt: string;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  key?: KeyAsset;
  sender?: User;
  recipient?: User;
  approver?: User | null;
}

export interface Notice {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  readAt?: string | null;
}

export interface PublicMeta { branches: Branch[]; departments: Department[]; categories: Category[] }

export interface AdminSummary {
  totalKeys: number;
  activeEmployees: number;
  assignedKeys: number;
  unassignedKeys: number;
  pendingHandovers: number;
  completedToday: number;
  expiredTransactions: number;
  cancelledTransactions: number;
  pendingApprovals: number;
  overdueKeys: number;
  lostKeys: number;
}

export interface AuditRecord {
  id: string;
  action: string;
  actor?: User | null;
  actorId?: string | null;
  keyId?: string | null;
  handoverId?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
}
