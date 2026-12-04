import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, Building2,
  CheckCircle2, Clock3, FileSpreadsheet, FileText, KeyRound,
  LockKeyhole, Plus, Printer, Search, ShieldAlert, ShieldCheck,
  UsersRound, X
} from 'lucide-react';
import { api, downloadUrl, isDemoMode, patch, post } from './api';
import { useApp } from './App';
import { useData } from './hooks';
import type { AdminSummary, AuditRecord, Handover, KeyAsset, PublicMeta, User } from './types';
import { Countdown, Empty, ErrorBox, Field, Loading, localDate, PageHead, Panel, Status, titleCase } from './ui';

type SummaryResponse = { summary: AdminSummary; recentHandovers?: Handover[]; weeklyActivity?: Record<string, unknown>[] };
type EmployeesResponse = { employees: User[] };
type KeysResponse = { keys: KeyAsset[] };
type HandoversResponse = { handovers: Handover[] };

function Kpi({ icon, label, value, tone, onClick }: { icon: ReactNode; label: string; value: number; tone: string; onClick?: () => void }) {
  return <button className="kpi" onClick={onClick} disabled={!onClick}><span className={`metric-icon metric-${tone}`}>{icon}</span><span>{label}</span><strong>{Number(value || 0).toLocaleString()}</strong><small>View details <ArrowUpRight size={13} /></small></button>;
}

export function AdminHome() {
  const { navigate } = useApp();
  const data = useData<SummaryResponse>('/admin/summary');
  const handovers = useData<HandoversResponse>('/handovers');
  useEffect(() => {
    const refresh = () => { void data.reload(); void handovers.reload(); };
    const events = isDemoMode() ? null : new EventSource('/api/admin/events');
    events?.addEventListener('refresh', refresh);
    const fallback = window.setInterval(refresh, 30_000);
    return () => { events?.close(); window.clearInterval(fallback); };
  }, [data.reload, handovers.reload]);
  const summary = data.data?.summary;
  const weekly = data.data?.weeklyActivity || [];
  const recent = data.data?.recentHandovers || handovers.data?.handovers.slice(0, 6) || [];
  const maxBar = Math.max(1, ...weekly.map((item) => Number(item.completed || 0) + Number(item.expired || 0)));
  return <><PageHead eyebrow="ADMINISTRATOR OVERVIEW" title="Key custody at a glance" description="Live operational view of physical keys, staff approvals, and handovers." action={<button className="button button-primary" onClick={() => navigate('/admin/keys')}><Plus size={18} /> Register key</button>} />
    {data.error && <ErrorBox message={data.error} onRetry={data.reload} />}
    {data.loading && !data.data ? <Loading label="Loading dashboard" /> : <><div className="kpi-grid"><Kpi icon={<KeyRound size={21} />} label="Registered keys" value={summary?.totalKeys || 0} tone="mint" onClick={() => navigate('/admin/keys')} /><Kpi icon={<UsersRound size={21} />} label="Active employees" value={summary?.activeEmployees || 0} tone="blue" onClick={() => navigate('/admin/employees')} /><Kpi icon={<CheckCircle2 size={21} />} label="Assigned keys" value={summary?.assignedKeys || 0} tone="mint" onClick={() => navigate('/admin/keys')} /><Kpi icon={<Clock3 size={21} />} label="Pending handovers" value={summary?.pendingHandovers || 0} tone="gold" onClick={() => navigate('/admin/transactions')} /><Kpi icon={<Activity size={21} />} label="Completed today" value={summary?.completedToday || 0} tone="blue" onClick={() => navigate('/admin/transactions')} /><Kpi icon={<ShieldAlert size={21} />} label="Expired" value={summary?.expiredTransactions || 0} tone="rose" onClick={() => navigate('/admin/transactions')} /><Kpi icon={<X size={21} />} label="Cancelled" value={summary?.cancelledTransactions || 0} tone="slate" onClick={() => navigate('/admin/transactions')} /><Kpi icon={<Clock3 size={21} />} label="Overdue keys" value={summary?.overdueKeys || 0} tone="gold" onClick={() => navigate('/admin/keys')} /><Kpi icon={<ShieldAlert size={21} />} label="Missing keys" value={summary?.lostKeys || 0} tone="rose" onClick={() => navigate('/admin/keys')} /><Kpi icon={<UsersRound size={21} />} label="Awaiting approval" value={summary?.pendingApprovals || 0} tone="gold" onClick={() => navigate('/admin/employees')} /><Kpi icon={<LockKeyhole size={21} />} label="Unassigned keys" value={summary?.unassignedKeys || 0} tone="slate" onClick={() => navigate('/admin/keys')} /></div>
    <div className="admin-dashboard-grid"><Panel title="Weekly handover activity" subtitle="Completed and expired transactions"><div className="chart-legend"><span><i className="legend-complete" /> Completed</span><span><i className="legend-expired" /> Expired</span></div>{weekly.length ? <div className="bar-chart" role="img" aria-label="Weekly handover activity"><div className="bar-grid"><span>{maxBar}</span><span>{Math.round(maxBar / 2)}</span><span>0</span></div><div className="bar-groups">{weekly.map((item, index) => <div className="bar-group" key={index}><div className="bar-stack"><span className="bar-complete" style={{ height: `${Math.max(3, Number(item.completed || 0) / maxBar * 100)}%` }} title={`${item.completed || 0} completed`} /><span className="bar-expired" style={{ height: `${Math.max(3, Number(item.expired || 0) / maxBar * 100)}%` }} title={`${item.expired || 0} expired`} /></div><small>{String(item.day || item.date || item.label || index + 1).slice(0, 3)}</small></div>)}</div></div> : <Empty title="No activity recorded yet" detail="The chart will update as handovers are completed." />}</Panel><Panel title="Needs attention" subtitle="Operational items to review"><div className="attention-list"><button onClick={() => navigate('/admin/employees')}><span className="attention-icon attention-gold"><UsersRound size={20} /></span><div><strong>Employee approvals</strong><small>Verify registration requests</small></div><b>{summary?.pendingApprovals || 0}</b><ArrowRight size={17} /></button><button onClick={() => navigate('/admin/transactions')}><span className="attention-icon attention-blue"><Clock3 size={20} /></span><div><strong>Pending handovers</strong><small>Track the five-minute window</small></div><b>{summary?.pendingHandovers || 0}</b><ArrowRight size={17} /></button><button onClick={() => navigate('/admin/keys')}><span className="attention-icon attention-rose"><ShieldAlert size={20} /></span><div><strong>Lost or overdue keys</strong><small>Follow up with custodians</small></div><b>{(summary?.lostKeys || 0) + (summary?.overdueKeys || 0)}</b><ArrowRight size={17} /></button></div></Panel></div>
    <Panel title="Recent key movements" subtitle="Latest handovers across your bank" action={<button className="text-button" onClick={() => navigate('/admin/transactions')}>All transactions <ArrowRight size={15} /></button>}>{recent.length ? <div className="table-wrap"><table><thead><tr><th>Key</th><th>From</th><th>To</th><th>Started</th><th>Status</th></tr></thead><tbody>{recent.map((item) => <tr key={item.id}><td><strong>{item.key?.name || 'Key'}</strong><small>{item.key?.keyCode || item.keyId}</small></td><td>{item.sender?.fullName || '—'}</td><td>{item.recipient?.fullName || '—'}</td><td>{localDate(item.initiatedAt)}</td><td><Status value={item.status} /></td></tr>)}</tbody></table></div> : <Empty title="No key movements yet" />}</Panel></>}
  </>;
}

export function EmployeesPage() {
  const { flash } = useApp();
  const data = useData<EmployeesResponse>('/admin/employees');
  const [tab, setTab] = useState<'pending' | 'all'>('pending');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<User | null>(null);
  const [resetEmployee, setResetEmployee] = useState<User | null>(null);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingCount = (data.data?.employees || []).filter((employee) => employee.status === 'PENDING_APPROVAL').length;
  const rows = (data.data?.employees || []).filter((employee) => (tab === 'all' || employee.status === 'PENDING_APPROVAL') && `${employee.fullName} ${employee.staffNumber}`.toLowerCase().includes(query.toLowerCase()));
  function choose(employee: User, value: string) { setSelected(employee); setDecision(value); setReason(''); }
  async function decide(event: FormEvent) {
    event.preventDefault(); if (!selected || !decision) return;
    setBusy(true);
    try { await post(`/admin/employees/${selected.id}/decision`, { decision, reason: reason.trim() || undefined }); flash(`${selected.fullName}: ${titleCase(decision)} recorded.`); setSelected(null); await data.reload(); }
    catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not update employee.', 'error'); }
    finally { setBusy(false); }
  }
  return <><PageHead eyebrow="ACCESS CONTROL" title="Employees & approvals" description="Verify registrations and manage staff access to the custody system." /><Panel><div className="tab-toolbar"><div className="tabs"><button className={tab === 'pending' ? 'tab-active' : ''} onClick={() => setTab('pending')}>Pending approvals <span>{pendingCount}</span></button><button className={tab === 'all' ? 'tab-active' : ''} onClick={() => setTab('all')}>All employees</button></div><div className="search-field"><Search size={17} /><input aria-label="Search employees" placeholder="Search name or staff number" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div>{data.error && <ErrorBox message={data.error} onRetry={data.reload} />}{data.loading && !data.data ? <Loading /> : rows.length ? <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Staff number</th><th>Branch</th><th>Department</th><th>Account</th><th>Action</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td><div className="table-person"><span className="mini-avatar">{item.fullName.split(' ').map((word) => word[0]).slice(0,2).join('')}</span><strong>{item.fullName}</strong></div></td><td>{item.staffNumber}</td><td>{item.branch?.name || '—'}</td><td>{item.department?.name || '—'}</td><td><Status value={item.status} /></td><td><div className="table-actions">{item.status === 'PENDING_APPROVAL' ? <><button className="mini-button mini-approve" onClick={() => choose(item, 'APPROVE')}>Approve</button><button className="mini-button" onClick={() => choose(item, 'REJECT')}>Reject</button></> : item.status === 'ACTIVE' ? <><button className="mini-button" onClick={() => choose(item, 'SUSPEND')}>Suspend</button><button className="mini-button" onClick={() => choose(item, 'DEACTIVATE')}>Deactivate</button><button className="mini-button" onClick={() => setResetEmployee(item)}>Reset password</button></> : item.status === 'SUSPENDED' ? <><button className="mini-button" onClick={() => choose(item, 'REACTIVATE')}>Reactivate</button><button className="mini-button" onClick={() => choose(item, 'DEACTIVATE')}>Deactivate</button></> : item.status === 'DEACTIVATED' ? <button className="mini-button" onClick={() => choose(item, 'REACTIVATE')}>Reactivate</button> : '—'}</div></td></tr>)}</tbody></table></div> : <Empty title={tab === 'pending' ? 'No pending registrations' : 'No employees match'} detail={tab === 'pending' ? 'New requests will appear here.' : 'Try another search.'} />}</Panel>{selected && <div className="modal-backdrop" role="presentation" onMouseDown={() => setSelected(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="decision-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setSelected(null)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><ShieldCheck size={24} /></div><h2 id="decision-title">{titleCase(decision)} access</h2><p>Apply this decision to <strong>{selected.fullName}</strong> ({selected.staffNumber})?</p><form onSubmit={decide}><Field htmlFor="decision-reason" label="Reason"><textarea id="decision-reason" rows={3} value={reason} required={decision !== 'APPROVE'} onChange={(event) => setReason(event.target.value)} placeholder="Record why this decision was made" /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setSelected(null)}>Back</button><button className="button button-primary" disabled={busy} type="submit">Confirm {titleCase(decision)}</button></div></form></div></div>}{resetEmployee && <ResetPasswordModal employee={resetEmployee} onClose={() => { setResetEmployee(null); void data.reload(); }} flash={flash} />}</>;
}

function ResetPasswordModal({ employee, onClose, flash }: { employee: User; onClose: () => void; flash: (text: string, kind?: 'success' | 'error') => void }) {
  const [reason, setReason] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [code, setCode] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reset(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await post<{ temporaryPassword: string }>(`/admin/employees/${employee.id}/reset-password`, { reason: reason.trim(), adminPassword, code: code.trim() });
      setTemporaryPassword(result.temporaryPassword);
      setAdminPassword(''); setCode('');
      flash('Temporary password issued. Existing employee sessions were revoked.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reset the password.'); }
    finally { setBusy(false); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={temporaryPassword ? undefined : onClose}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reset-password-title" onMouseDown={(event) => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
      <div className="modal-icon"><LockKeyhole size={24} /></div>
      <h2 id="reset-password-title">Reset employee password</h2>
      <p><strong>{employee.fullName}</strong> ({employee.staffNumber})</p>
      {temporaryPassword ? <div className="reset-result"><p>This temporary password is shown once. Deliver it through your bank-approved secure channel after verifying the employee's identity. The employee must change it at sign-in.</p><code>{temporaryPassword}</code><button className="button button-primary" onClick={onClose}>Done</button></div> : <form onSubmit={reset} className="reset-form">
        <Field htmlFor="reset-reason" label="Identity verification and reason"><textarea id="reset-reason" required maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="How was the employee's identity verified?" /></Field>
        <Field htmlFor="reset-admin-password" label="Your administrator password"><input id="reset-admin-password" type="password" autoComplete="current-password" required value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} /></Field>
        <Field htmlFor="reset-mfa-code" label="Your authenticator code"><input id="reset-mfa-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} /></Field>
        {error && <ErrorBox message={error} />}
        <div className="modal-actions"><button className="button button-outline" type="button" onClick={onClose}>Cancel</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Issue temporary password'}</button></div>
      </form>}
    </div>
  </div>;
}

export function AdminKeys() {
  const { flash } = useApp();
  const keys = useData<KeysResponse>('/keys');
  const meta = useData<PublicMeta>('/meta/public');
  const employees = useData<EmployeesResponse>('/admin/employees');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ keyCode: '', name: '', referenceNumber: '', description: '', categoryId: '', branchId: '', departmentId: '', custodianId: '', requiresApproval: false });
  const [assignKey, setAssignKey] = useState<KeyAsset | null>(null);
  const [assignEmployeeId, setAssignEmployeeId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [statusKey, setStatusKey] = useState<KeyAsset | null>(null);
  const [nextStatus, setNextStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const filtered = (keys.data?.keys || []).filter((key) => (!status || key.status === status) && `${key.name} ${key.keyCode} ${key.referenceNumber} ${key.custodian?.fullName || ''}`.toLowerCase().includes(query.toLowerCase()));
  const departments = (meta.data?.departments || []).filter((department) => department.branchId === form.branchId);
  const eligibleEmployees = (employees.data?.employees || []).filter((employee) => employee.status === 'ACTIVE' && (!form.branchId || employee.branchId === form.branchId) && (!form.departmentId || employee.departmentId === form.departmentId));
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    try { await post('/keys', { ...form, custodianId: form.custodianId || undefined, description: form.description || undefined }); flash('Key registered. Its QR label is ready to print.'); setShowForm(false); setForm({ keyCode:'',name:'',referenceNumber:'',description:'',categoryId:'',branchId:'',departmentId:'',custodianId:'',requiresApproval:false }); await keys.reload(); }
    catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not register key.', 'error'); }
    finally { setBusy(false); }
  }
  async function assign(event: FormEvent) {
    event.preventDefault(); if (!assignKey) return; setBusy(true);
    try { await post(`/keys/${assignKey.id}/assign`, { custodianId: assignEmployeeId, reason: assignReason.trim() }); flash('Key custodian updated and audited.'); setAssignKey(null); await keys.reload(); }
    catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not assign key.', 'error'); }
    finally { setBusy(false); }
  }
  async function changeStatus(event: FormEvent) {
    event.preventDefault(); if (!statusKey || !nextStatus || nextStatus === statusKey.status) return;
    setBusy(true);
    try {
      await patch(`/keys/${statusKey.id}/status`, { status: nextStatus, reason: statusReason.trim() });
      flash(`${statusKey.name} marked ${titleCase(nextStatus)}. The change was audited.`);
      setStatusKey(null);
      await keys.reload();
    } catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not change key status.', 'error'); }
    finally { setBusy(false); }
  }
  function printQr(key: KeyAsset) { const windowRef = window.open(downloadUrl(`/keys/${key.id}/qr.svg`), '_blank', 'noopener,noreferrer'); if (!windowRef) flash('Allow pop-ups to open the QR label.', 'error'); }
  return <><PageHead eyebrow="KEY CUSTODY REGISTER" title="Key inventory" description="Register physical keys, see current custodians, and print unique QR labels." action={<button className="button button-primary" onClick={() => setShowForm(true)}><Plus size={18} /> Register key</button>} /><Panel><div className="filters"><div className="search-field"><Search size={17} /><input aria-label="Search key inventory" placeholder="Search key, ID, reference or custodian" value={query} onChange={(event) => setQuery(event.target.value)} /></div><select aria-label="Filter key status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{['ASSIGNED','UNASSIGNED','PENDING_HANDOVER','OVERDUE','LOST_MISSING','MAINTENANCE','INACTIVE'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><span className="toolbar-count">{filtered.length} keys</span></div>{keys.error && <ErrorBox message={keys.error} onRetry={keys.reload} />}{keys.loading && !keys.data ? <Loading /> : filtered.length ? <div className="table-wrap"><table><thead><tr><th>Key</th><th>Category</th><th>Branch</th><th>Custodian</th><th>Status</th><th>Last movement</th><th>Pending recipient</th><th>QR & custody</th></tr></thead><tbody>{filtered.map((key) => <tr key={key.id}><td><strong>{key.name}</strong><small>{key.keyCode} · {key.referenceNumber}</small></td><td>{key.category?.name || '—'}{key.requiresApproval && <small>Maker-checker</small>}</td><td>{key.branch?.name || '—'}<small>{key.department?.name || ''}</small></td><td>{key.custodian?.fullName || 'Unassigned'}<small>{key.custodian?.staffNumber || ''}</small></td><td><Status value={key.status} /></td><td>{localDate(key.lastHandoverAt)}</td><td>{key.pendingHandover ? <><strong>{key.pendingHandover.recipient?.fullName || 'Recipient'}</strong><small><Countdown expiresAt={key.pendingHandover.expiresAt} compact /></small></> : '—'}</td><td><div className="table-actions"><button className="icon-button" title="Open printable QR code" aria-label={`Print QR for ${key.name}`} onClick={() => printQr(key)}><Printer size={17} /></button><a className="icon-button" title="Download QR label" aria-label={`Download QR for ${key.name}`} href={downloadUrl(`/keys/${key.id}/qr.svg?download=1`)} download><ArrowDownToLine size={17} /></a><button className="mini-button" onClick={() => { setAssignKey(key); setAssignEmployeeId(key.custodianId || ''); setAssignReason(''); }}>Assign</button><button className="mini-button" disabled={key.status === 'PENDING_HANDOVER'} title={key.status === 'PENDING_HANDOVER' ? 'Resolve the pending handover first' : 'Change key status'} onClick={() => { setStatusKey(key); setNextStatus(key.status); setStatusReason(''); }}>Status</button></div></td></tr>)}</tbody></table></div> : <Empty title={query || status ? 'No matching keys' : 'No keys registered'} detail={query || status ? 'Try different filters.' : 'Register the first physical key to begin.'} />}</Panel>
    <KeyAccessPanel keys={keys.data?.keys || []} employees={employees.data?.employees || []} flash={flash} />
    {statusKey && <div className="modal-backdrop" role="presentation" onMouseDown={() => setStatusKey(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="key-status-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setStatusKey(null)} aria-label="Close"><X size={20} /></button>
        <div className="modal-icon"><ShieldAlert size={23} /></div>
        <h2 id="key-status-title">Change key status</h2>
        <p><strong>{statusKey.name}</strong> ({statusKey.keyCode}) is currently {titleCase(statusKey.status)}. Record the operational reason for this change.</p>
        <form onSubmit={changeStatus}>
          <Field htmlFor="new-key-status" label="New status"><select id="new-key-status" required value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>
            {(statusKey.custodianId ? ['ASSIGNED','OVERDUE','LOST_MISSING','MAINTENANCE','INACTIVE'] : ['UNASSIGNED','LOST_MISSING','MAINTENANCE','INACTIVE']).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
          </select></Field>
          <Field htmlFor="key-status-reason" label="Reason"><textarea id="key-status-reason" required maxLength={500} rows={3} value={statusReason} onChange={(event) => setStatusReason(event.target.value)} placeholder="Describe the incident or verified status change" /></Field>
          <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setStatusKey(null)}>Cancel</button><button className="button button-primary" type="submit" disabled={busy || !statusReason.trim() || nextStatus === statusKey.status}>Save status</button></div>
        </form>
      </div>
    </div>}
    {showForm && <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowForm(false)}><div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="create-key-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setShowForm(false)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><KeyRound size={23} /></div><h2 id="create-key-title">Register a physical key</h2><p>Every key receives its own unique QR label.</p><form onSubmit={create}><div className="field-grid"><Field htmlFor="key-code" label="Unique key ID"><input id="key-code" required value={form.keyCode} onChange={(event) => setForm({ ...form, keyCode: event.target.value })} placeholder="KEY-001" /></Field><Field htmlFor="key-name" label="Key name"><input id="key-name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Vault Key" /></Field></div><div className="field-grid"><Field htmlFor="key-reference" label="Reference number"><input id="key-reference" required value={form.referenceNumber} onChange={(event) => setForm({ ...form, referenceNumber: event.target.value })} /></Field><Field htmlFor="key-category" label="Category"><select id="key-category" required value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}><option value="">Select category</option>{meta.data?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field></div><div className="field-grid"><Field htmlFor="key-branch" label="Branch"><select id="key-branch" required value={form.branchId} onChange={(event) => setForm({ ...form, branchId: event.target.value, departmentId:'',custodianId:'' })}><option value="">Select branch</option>{meta.data?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field><Field htmlFor="key-department" label="Department"><select id="key-department" required value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })} disabled={!form.branchId}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></Field></div><Field htmlFor="key-custodian" label="Initial custodian (optional)"><select id="key-custodian" value={form.custodianId} onChange={(event) => setForm({ ...form, custodianId: event.target.value })}><option value="">Leave unassigned</option>{eligibleEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.staffNumber}</option>)}</select></Field><Field htmlFor="key-description" label="Description"><textarea id="key-description" rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field><label className="checkbox-row"><input type="checkbox" checked={form.requiresApproval} onChange={(event) => setForm({ ...form, requiresApproval: event.target.checked })} /> Require independent administrator approval before takeover (maker-checker)</label><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>Register key</button></div></form></div></div>}
    {assignKey && <div className="modal-backdrop" role="presentation" onMouseDown={() => setAssignKey(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="assign-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setAssignKey(null)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><ShieldCheck size={23} /></div><h2 id="assign-title">Assign {assignKey.name}</h2><p>Administrative reassignment requires a recorded reason. Confirm physical custody before saving.</p><form onSubmit={assign}><Field htmlFor="assign-employee" label="Authorized custodian"><select id="assign-employee" required value={assignEmployeeId} onChange={(event) => setAssignEmployeeId(event.target.value)}><option value="">Select employee</option>{(employees.data?.employees || []).filter((employee) => employee.status === 'ACTIVE' && employee.branchId === assignKey.branchId && employee.departmentId === assignKey.departmentId).map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.staffNumber}</option>)}</select></Field><Field htmlFor="assign-reason" label="Reason"><textarea id="assign-reason" rows={3} required value={assignReason} onChange={(event) => setAssignReason(event.target.value)} placeholder="Explain why this assignment is needed" /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setAssignKey(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || !assignEmployeeId}>Confirm assignment</button></div></form></div></div>}
  </>;
}

type AccessGrant = { id: string; keyId: string; userId: string; user: User; key: { id: string; keyCode: string; name: string } };

function KeyAccessPanel({ keys, employees, flash }: { keys: KeyAsset[]; employees: User[]; flash: (text: string, kind?: 'success' | 'error') => void }) {
  const grants = useData<{ grants: AccessGrant[] }>('/admin/key-access');
  const [keyId, setKeyId] = useState('');
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [revokeGrant, setRevokeGrant] = useState<AccessGrant | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const existing = new Set((grants.data?.grants || []).filter((item) => item.keyId === keyId).map((item) => item.userId));

  async function grant(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await post('/admin/key-access', { keyId, userId, reason: reason.trim() });
      setUserId(''); setReason('');
      await grants.reload();
      flash('Explicit key access granted and audited.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not grant access.'); }
    finally { setBusy(false); }
  }

  async function revoke(event: FormEvent) {
    event.preventDefault(); if (!revokeGrant) return;
    setBusy(true); setError('');
    try {
      await api(`/admin/key-access/${revokeGrant.id}`, { method: 'DELETE', body: JSON.stringify({ reason: revokeReason.trim() }) });
      setRevokeGrant(null); setRevokeReason('');
      await grants.reload();
      flash('Explicit key access revoked and audited.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not revoke access.'); }
    finally { setBusy(false); }
  }

  return <Panel title="Explicit key access" subtitle="Authorize a named employee for a key outside their normal branch or department policy">
    <form className="access-form" onSubmit={grant}>
      <Field htmlFor="access-key" label="Key"><select id="access-key" required value={keyId} onChange={(event) => { setKeyId(event.target.value); setUserId(''); }}><option value="">Select key</option>{keys.map((key) => <option key={key.id} value={key.id}>{key.keyCode} · {key.name}</option>)}</select></Field>
      <Field htmlFor="access-employee" label="Employee"><select id="access-employee" required value={userId} disabled={!keyId} onChange={(event) => setUserId(event.target.value)}><option value="">Select employee</option>{employees.filter((employee) => employee.status === 'ACTIVE' && !existing.has(employee.id)).map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.staffNumber}</option>)}</select></Field>
      <Field htmlFor="access-reason" label="Authorization reason"><input id="access-reason" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
      <button className="button button-primary" type="submit" disabled={busy || !keyId || !userId}>Grant access</button>
    </form>
    {error && <ErrorBox message={error} />}
    {grants.error && <ErrorBox message={grants.error} onRetry={grants.reload} />}
    {grants.loading && !grants.data ? <Loading /> : (grants.data?.grants || []).length ? <div className="table-wrap access-table"><table><thead><tr><th>Key</th><th>Employee</th><th>Branch</th><th>Action</th></tr></thead><tbody>{grants.data!.grants.map((item) => <tr key={item.id}><td>{item.key.keyCode} · {item.key.name}</td><td>{item.user.fullName} ({item.user.staffNumber})</td><td>{item.user.branch?.name || '—'}</td><td><button className="mini-button" onClick={() => { setRevokeGrant(item); setRevokeReason(''); setError(''); }}>Revoke</button></td></tr>)}</tbody></table></div> : <Empty title="No explicit grants" detail="Normal branch and department access remains in effect." />}
    {revokeGrant && <div className="modal-backdrop" role="presentation" onMouseDown={() => setRevokeGrant(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="revoke-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setRevokeGrant(null)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><ShieldAlert size={24} /></div><h2 id="revoke-title">Revoke key access</h2><p>Remove {revokeGrant.user.fullName}'s explicit access to {revokeGrant.key.name}?</p><form onSubmit={revoke}><Field htmlFor="revoke-reason" label="Reason"><textarea id="revoke-reason" required rows={2} maxLength={500} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setRevokeGrant(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>Revoke access</button></div></form></div></div>}
  </Panel>;
}

export function AdminTransactions() {
  const { flash } = useApp();
  const data = useData<HandoversResponse>('/handovers');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [approveItem, setApproveItem] = useState<Handover | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const refresh = () => { void data.reload(); };
    const events = new EventSource('/api/admin/events');
    events.addEventListener('refresh', refresh);
    const fallback = window.setInterval(refresh, 30_000);
    return () => { events.close(); window.clearInterval(fallback); };
  }, [data.reload]);
  const rows = (data.data?.handovers || []).filter((item) => (!status || item.status === status) && `${item.key?.name || ''} ${item.key?.keyCode || ''} ${item.sender?.fullName || ''} ${item.recipient?.fullName || ''}`.toLowerCase().includes(search.toLowerCase()));
  async function approve(event: FormEvent) { event.preventDefault(); if (!approveItem) return; setBusy(true); try { await post(`/handovers/${approveItem.id}/approve`, { reason: reason.trim() || undefined }); flash('Independent approval recorded.'); setApproveItem(null); await data.reload(); } catch (cause) { flash(cause instanceof Error ? cause.message : 'Approval failed.', 'error'); } finally { setBusy(false); } }
  return <><PageHead eyebrow="LIVE CUSTODY FLOW" title="Transactions" description="Monitor pending, completed, expired, and cancelled key transfers." />{data.error && <ErrorBox message={data.error} onRetry={data.reload} />}<Panel><div className="filters"><div className="search-field"><Search size={17} /><input aria-label="Search transactions" placeholder="Key or employee" value={search} onChange={(event) => setSearch(event.target.value)} /></div><select aria-label="Filter transaction status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{['PENDING_TAKEOVER','COMPLETED','EXPIRED','CANCELLED'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><span className="toolbar-count">{rows.length} transactions</span></div>{data.loading && !data.data ? <Loading /> : rows.length ? <div className="table-wrap"><table><thead><tr><th>Key / ID</th><th>Handover employee</th><th>Recipient</th><th>Started</th><th>Status</th><th>Time left</th><th>Control</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td><strong>{item.key?.name || 'Key'}</strong><small>{item.key?.keyCode || item.keyId}</small></td><td>{item.sender?.fullName || '—'}<small>{item.sender?.staffNumber || ''}</small></td><td>{item.recipient?.fullName || '—'}<small>{item.recipient?.staffNumber || ''}</small></td><td>{localDate(item.initiatedAt)}</td><td><Status value={item.status} />{item.approvalStatus && <small>Approval: {titleCase(item.approvalStatus)}</small>}</td><td>{item.status === 'PENDING_TAKEOVER' ? <Countdown expiresAt={item.expiresAt} compact /> : '—'}</td><td>{item.status === 'PENDING_TAKEOVER' && item.key?.requiresApproval && item.approvalStatus === 'PENDING' ? <button className="mini-button mini-approve" onClick={() => { setApproveItem(item); setReason(''); }}>Approve</button> : '—'}</td></tr>)}</tbody></table></div> : <Empty title="No transactions match" detail="New key movements will appear here in real time." />}</Panel>{approveItem && <div className="modal-backdrop" role="presentation" onMouseDown={() => setApproveItem(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="approve-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setApproveItem(null)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><ShieldCheck size={24} /></div><h2 id="approve-title">Approve critical key transfer</h2><p>Independently verify the handover of <strong>{approveItem.key?.name}</strong> from {approveItem.sender?.fullName} to {approveItem.recipient?.fullName}.</p><form onSubmit={approve}><Field htmlFor="approval-reason" label="Approval notes (optional)"><textarea id="approval-reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Verification details" /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setApproveItem(null)}>Back</button><button className="button button-primary" type="submit" disabled={busy}>Record approval</button></div></form></div></div>}</>;
}

export function OrganisationPage() {
  const { flash } = useApp();
  const meta = useData<PublicMeta>('/meta/public');
  const [kind, setKind] = useState<'branch' | 'department' | 'category'>('branch');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  async function add(event: FormEvent) { event.preventDefault(); setBusy(true); try { await post(`/admin/${kind === 'branch' ? 'branches' : kind === 'department' ? 'departments' : 'categories'}`, kind === 'branch' ? { name, code } : kind === 'department' ? { name, branchId } : { name }); flash(`${titleCase(kind)} added.`); setName(''); setCode(''); setBranchId(''); await meta.reload(); } catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not save item.', 'error'); } finally { setBusy(false); } }
  return <><PageHead eyebrow="BANK STRUCTURE" title="Branches & departments" description="Maintain the organisation and key categories used for access checks." /><div className="organisation-grid"><Panel title="Branches" subtitle="Registered bank locations"><div className="simple-list">{meta.data?.branches.length ? meta.data.branches.map((item) => <div className="simple-list-row" key={item.id}><span className="simple-list-icon"><Building2 size={18} /></span><strong>{item.name}</strong><small>{item.code}</small></div>) : <Empty title="No branches" />}</div></Panel><Panel title="Departments" subtitle="Teams within each branch"><div className="simple-list">{meta.data?.departments.length ? meta.data.departments.map((item) => <div className="simple-list-row" key={item.id}><span className="simple-list-icon"><UsersRound size={18} /></span><strong>{item.name}</strong><small>{meta.data?.branches.find((branch) => branch.id === item.branchId)?.name || '—'}</small></div>) : <Empty title="No departments" />}</div></Panel><Panel title="Key categories" subtitle="Types of physical keys"><div className="simple-list">{meta.data?.categories.length ? meta.data.categories.map((item) => <div className="simple-list-row" key={item.id}><span className="simple-list-icon"><KeyRound size={18} /></span><strong>{item.name}</strong></div>) : <Empty title="No categories" />}</div></Panel><Panel title="Add organisation item" subtitle="Changes are recorded in the audit trail"><form onSubmit={add}><Field htmlFor="item-kind" label="Item type"><select id="item-kind" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="branch">Branch</option><option value="department">Department</option><option value="category">Key category</option></select></Field><Field htmlFor="item-name" label="Name"><input id="item-name" required value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === 'branch' ? 'Colombo Main Branch' : kind === 'department' ? 'Operations' : 'Vault Key'} /></Field>{kind === 'branch' && <Field htmlFor="item-code" label="Branch code"><input id="item-code" required value={code} onChange={(event) => setCode(event.target.value)} placeholder="CMB" /></Field>}{kind === 'department' && <Field htmlFor="item-branch" label="Branch"><select id="item-branch" required value={branchId} onChange={(event) => setBranchId(event.target.value)}><option value="">Select branch</option>{meta.data?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>}<button className="button button-primary" type="submit" disabled={busy || meta.loading}><Plus size={17} /> Add {kind}</button></form></Panel></div>{meta.error && <ErrorBox message={meta.error} onRetry={meta.reload} />}</>;
}

const reportTypes = [
  { value: 'movements', label: 'Key movements', description: 'All handover activity and outcomes' },
  { value: 'custody', label: 'Current custody', description: 'Current key holders across branches' },
  { value: 'pending', label: 'Pending handovers', description: 'Transfers still awaiting takeover' },
  { value: 'expired', label: 'Expired transactions', description: 'Transfers that exceeded five minutes' },
  { value: 'reconciliation', label: 'End-of-day reconciliation', description: 'Physical custody summary for branch closure' },
  { value: 'key-history', label: 'Individual key history', description: 'All transfers for a selected key' },
  { value: 'employee-custody', label: 'Employee custody', description: 'Keys currently held by one employee' },
  { value: 'branch-keys', label: 'Branch key register', description: 'Current key inventory for a branch' },
  { value: 'security', label: 'Security audit', description: 'Audited system and access events' }
];

export function ReportsPage() {
  const { flash } = useApp();
  const keys = useData<KeysResponse>('/keys');
  const employees = useData<EmployeesResponse>('/admin/employees');
  const meta = useData<PublicMeta>('/meta/public');
  const [type, setType] = useState('movements');
  const [keyId, setKeyId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [generatedAt, setGeneratedAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isSnapshot = ['custody', 'reconciliation', 'employee-custody', 'branch-keys'].includes(type);
  const canGenerate = (type !== 'key-history' || Boolean(keyId)) && (type !== 'employee-custody' || Boolean(employeeId)) && (type !== 'branch-keys' || Boolean(branchId));

  function reportPath(format: 'json' | 'csv' | 'xlsx' | 'pdf') {
    const query = new URLSearchParams({ type, format });
    if (keyId && type !== 'security') query.set('keyId', keyId);
    if (employeeId) query.set('employeeId', employeeId);
    if (branchId && type !== 'security') query.set('branchId', branchId);
    if (!isSnapshot && fromDate) query.set('from', new Date(`${fromDate}T00:00:00+05:30`).toISOString());
    if (!isSnapshot && toDate) query.set('to', new Date(`${toDate}T23:59:59.999+05:30`).toISOString());
    return `/admin/reports?${query.toString()}`;
  }

  async function generate() {
    if (!canGenerate) return;
    setBusy(true); setError('');
    try {
      const result = await api<{ rows: Record<string, unknown>[]; generatedAt: string }>(reportPath('json'));
      setRows(result.rows || []);
      setGeneratedAt(result.generatedAt);
      flash('Report generated from current records.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not generate report.'); }
    finally { setBusy(false); }
  }

  const columns = rows.length ? Object.keys(rows[0]).filter((key) => !['id', 'internalId'].includes(key)) : [];
  return <>
    <PageHead eyebrow="MANAGEMENT REPORTING" title="Reports & exports" description="Generate current custody, movement, and audit records. Exports are checked and logged by the server." />
    <div className="report-grid">
      <Panel title="Choose a report" subtitle="Select the record set and filters you need">
        <div className="report-options">{reportTypes.map((item) => <label className={`report-option ${type === item.value ? 'report-option-selected' : ''}`} key={item.value}><input type="radio" name="report" checked={type === item.value} onChange={() => { setType(item.value); setRows([]); setGeneratedAt(''); }} /><span className="report-option-icon"><FileText size={19} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span><span className="radio-mark" /></label>)}</div>
        <div className="report-filter-grid">
          {type !== 'security' && <Field htmlFor="report-key" label={type === 'key-history' ? 'Key (required)' : 'Key (optional)'}><select id="report-key" required={type === 'key-history'} value={keyId} onChange={(event) => setKeyId(event.target.value)}><option value="">All keys</option>{keys.data?.keys.map((key) => <option key={key.id} value={key.id}>{key.keyCode} · {key.name}</option>)}</select></Field>}
          <Field htmlFor="report-employee" label={type === 'employee-custody' ? 'Employee (required)' : 'Employee (optional)'}><select id="report-employee" required={type === 'employee-custody'} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="">All employees</option>{employees.data?.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.staffNumber}</option>)}</select></Field>
          {type !== 'security' && <Field htmlFor="report-branch" label={type === 'branch-keys' ? 'Branch (required)' : 'Branch (optional)'}><select id="report-branch" required={type === 'branch-keys'} value={branchId} onChange={(event) => setBranchId(event.target.value)}><option value="">All branches</option>{meta.data?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>}
          {!isSnapshot && <><Field htmlFor="report-from" label="From date (Sri Lanka time)"><input id="report-from" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></Field><Field htmlFor="report-to" label="To date (Sri Lanka time)"><input id="report-to" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></Field></>}
        </div>
        <button className="button button-primary" onClick={generate} disabled={busy || !canGenerate}><FileSpreadsheet size={18} /> {busy ? 'Generating…' : 'Generate report'}</button>
      </Panel>
      <Panel title="Export" subtitle="Save a copy for an authorized audit"><div className="export-card"><span className="export-icon"><ArrowDownToLine size={24} /></span><h3>Export report</h3><p>Download the selected view. Each export is recorded in the audit trail.</p>{canGenerate ? <div className="export-actions">{(['csv', 'xlsx', 'pdf'] as const).map((format) => <a key={format} className="button button-outline" href={downloadUrl(reportPath(format))} download>{format.toUpperCase()} <ArrowDownToLine size={16} /></a>)}</div> : <p>Select the required key, employee, or branch first.</p>}</div></Panel>
    </div>
    {error && <ErrorBox message={error} />}
    {generatedAt && <Panel title={`${reportTypes.find((item) => item.value === type)?.label} report`} subtitle={`Generated ${localDate(generatedAt)} · ${rows.length} records`}>{rows.length ? <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{titleCase(column.replace(/([A-Z])/g, '_$1'))}</th>)}</tr></thead><tbody>{rows.slice(0, 100).map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{formatCell(row[column])}</td>)}</tr>)}</tbody></table>{rows.length > 100 && <p className="table-footnote">Showing the first 100 rows. Export to view up to 5,000 records.</p>}</div> : <Empty title="No records in this report" />}</Panel>}
  </>;
}

function formatCell(value: unknown): string { if (value == null) return '—'; if (typeof value === 'object') return JSON.stringify(value); if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return localDate(value); return String(value); }

export function AuditPage() {
  const data = useData<{ audit: AuditRecord[] }>('/admin/audit');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AuditRecord | null>(null);
  const rows = (data.data?.audit || []).filter((item) => `${item.action} ${item.actor?.fullName || ''} ${item.keyId || ''} ${item.handoverId || ''}`.toLowerCase().includes(query.toLowerCase()));
  return <><PageHead eyebrow="SECURITY RECORD" title="Audit trail" description="Review recorded application events, including who acted, when, and why." /><Panel><div className="toolbar"><div className="search-field"><Search size={17} /><input aria-label="Search audit trail" placeholder="Action, employee, key or transaction" value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="toolbar-count">{rows.length} events</span></div>{data.error && <ErrorBox message={data.error} onRetry={data.reload} />}{data.loading && !data.data ? <Loading /> : rows.length ? <div className="table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>Employee</th><th>Key / transaction</th><th>Reason</th><th>Details</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td>{localDate(item.createdAt)}</td><td><strong>{titleCase(item.action)}</strong></td><td>{item.actor?.fullName || item.actorId || 'System'}</td><td>{item.keyId || item.handoverId || '—'}</td><td>{item.reason || '—'}</td><td><button className="text-button" onClick={() => setSelected(item)}>View</button></td></tr>)}</tbody></table></div> : <Empty title="No audit events match" />}</Panel>{selected && <div className="modal-backdrop" role="presentation" onMouseDown={() => setSelected(null)}><div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="audit-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setSelected(null)} aria-label="Close"><X size={20} /></button><div className="modal-icon"><ShieldCheck size={23} /></div><h2 id="audit-title">{titleCase(selected.action)}</h2><div className="audit-details"><div><span>Recorded</span><strong>{localDate(selected.createdAt)}</strong></div><div><span>Employee</span><strong>{selected.actor?.fullName || selected.actorId || 'System'}</strong></div><div><span>Key</span><strong>{selected.keyId || '—'}</strong></div><div><span>Transaction</span><strong>{selected.handoverId || '—'}</strong></div><div><span>IP address</span><strong>{selected.ipAddress || '—'}</strong></div><div><span>Reason</span><strong>{selected.reason || '—'}</strong></div></div><div className="audit-diffs"><div><h3>Previous value</h3><pre>{JSON.stringify(selected.previousValue ?? null, null, 2)}</pre></div><div><h3>Updated value</h3><pre>{JSON.stringify(selected.newValue ?? null, null, 2)}</pre></div></div></div></div>}</>;
}

export function SettingsPage() {
  const { user, navigate, flash } = useApp();
  const data = useData<{ settings: { handoverWindowSeconds: number; sessionTimeoutMinutes: number; reminderThresholdSeconds: number; maxLoginFailures: number } }>('/admin/settings');
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState(480);
  const [reminderThresholdSeconds, setReminderThresholdSeconds] = useState(60);
  const [maxLoginFailures, setMaxLoginFailures] = useState(5);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!data.data) return;
    setSessionTimeoutMinutes(data.data.settings.sessionTimeoutMinutes);
    setReminderThresholdSeconds(data.data.settings.reminderThresholdSeconds);
    setMaxLoginFailures(data.data.settings.maxLoginFailures);
  }, [data.data]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await patch('/admin/settings', { sessionTimeoutMinutes, reminderThresholdSeconds, maxLoginFailures, reason: reason.trim() });
      setReason('');
      await data.reload();
      flash('System settings updated and audited.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save settings.'); }
    finally { setBusy(false); }
  }

  return <>
    <PageHead eyebrow="SYSTEM CONTROLS" title="Settings" description="Configure account safeguards and takeover reminders. Every change is audited." />
    {data.error && <ErrorBox message={data.error} onRetry={data.reload} />}
    <div className="settings-grid">
      <Panel title="Transfer controls">
        <div className="settings-row"><span className="settings-icon"><Clock3 size={19} /></span><div><strong>Acceptance window</strong><small>Five minutes from initiation, enforced by the server</small></div><span className="settings-value">05:00</span></div>
        <div className="settings-row"><span className="settings-icon"><ShieldCheck size={19} /></span><div><strong>Maker-checker</strong><small>Required when a key is marked critical at registration</small></div><span className="settings-value">Per key</span></div>
        <div className="settings-row"><span className="settings-icon"><LockKeyhole size={19} /></span><div><strong>Physical QR verification</strong><small>Required to initiate and accept a handover</small></div><span className="settings-value">Required</span></div>
      </Panel>
      <Panel title="Account security">
        <div className="settings-row"><span className="settings-icon"><ShieldCheck size={19} /></span><div><strong>Administrator MFA</strong><small>Authenticator app required for administration</small></div><Status value={user.mfaEnabled ? 'ACTIVE' : 'PENDING'} /></div>
        <button className="button button-outline" onClick={() => navigate('/profile')}>Manage my security <ArrowRight size={16} /></button>
      </Panel>
      <Panel title="Adjust operating limits" subtitle="Existing sessions keep their original expiry">
        {data.loading && !data.data ? <Loading /> : <form className="settings-form" onSubmit={save}>
          <Field htmlFor="session-minutes" label="New session lifetime (minutes)"><input id="session-minutes" type="number" min={15} max={480} required value={sessionTimeoutMinutes} onChange={(event) => setSessionTimeoutMinutes(Number(event.target.value))} /></Field>
          <Field htmlFor="reminder-seconds" label="Takeover reminder before expiry (seconds)"><input id="reminder-seconds" type="number" min={30} max={120} required value={reminderThresholdSeconds} onChange={(event) => setReminderThresholdSeconds(Number(event.target.value))} /></Field>
          <Field htmlFor="login-failures" label="Failed logins before temporary lockout"><input id="login-failures" type="number" min={3} max={10} required value={maxLoginFailures} onChange={(event) => setMaxLoginFailures(Number(event.target.value))} /></Field>
          <Field htmlFor="settings-reason" label="Reason for change"><textarea id="settings-reason" rows={2} maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          {error && <ErrorBox message={error} />}
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
        </form>}
      </Panel>
    </div>
  </>;
}
