import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight, ArrowUpRight, Bell, Camera, Check, ChevronRight, CircleHelp, Clock3,
  Fingerprint, History, KeyRound, LogOut, QrCode, ScanLine, Search, ShieldCheck,
  ShieldAlert, Smartphone, X
} from 'lucide-react';
import { api, post } from './api';
import { useApp } from './App';
import { useData } from './hooks';
import type { Handover, KeyAsset, Notice, User } from './types';
import { Countdown, Empty, ErrorBox, Field, initials, Loading, localDate, localIsoDate, PageHead, Panel, Status, titleCase } from './ui';

type KeysResponse = { keys: KeyAsset[] };
type HandoversResponse = { handovers: Handover[] };
type NoticesResponse = { notifications: Notice[] };

export function EmployeeHome() {
  const { user, navigate } = useApp();
  const keys = useData<KeysResponse>('/keys');
  const handovers = useData<HandoversResponse>('/handovers');
  const notices = useData<NoticesResponse>('/notifications');
  useEffect(() => { const timer = window.setInterval(() => { void keys.reload(); void handovers.reload(); void notices.reload(); }, 20000); return () => window.clearInterval(timer); }, [keys.reload, handovers.reload, notices.reload]);
  const mine = (keys.data?.keys || []).filter((key) => key.custodianId === user.id);
  const incoming = (handovers.data?.handovers || []).filter((handover) => handover.recipientId === user.id && handover.status === 'PENDING_TAKEOVER');
  const outgoing = (handovers.data?.handovers || []).filter((handover) => handover.senderId === user.id && handover.status === 'PENDING_TAKEOVER');
  const recent = (handovers.data?.handovers || []).filter((handover) => handover.status !== 'PENDING_TAKEOVER').slice(0, 4);
  const error = keys.error || handovers.error || notices.error;
  return <>
    <PageHead eyebrow="EMPLOYEE DASHBOARD" title={`Welcome back, ${user.fullName.split(' ')[0]}`} description={`Staff ${user.staffNumber} · ${user.branch?.name || 'Your branch'}`} action={<button className="button button-primary" onClick={() => navigate('/scan')}><ScanLine size={19} /> Scan QR code</button>} />
    {error && <ErrorBox message={error} onRetry={() => { void keys.reload(); void handovers.reload(); void notices.reload(); }} />}
    <div className="metric-grid employee-metrics"><Metric icon={<KeyRound size={21} />} label="Keys in custody" value={mine.length} tone="mint" /><Metric icon={<ArrowRight size={21} />} label="Incoming requests" value={incoming.length} tone="gold" /><Metric icon={<Clock3 size={21} />} label="Outgoing requests" value={outgoing.length} tone="blue" /></div>
    <div className="content-grid">
      <div className="main-stack"><Panel title="Incoming handovers" subtitle="Scan the physical key before accepting custody" action={<button className="text-button" onClick={() => navigate('/scan')}>Open scanner <ArrowUpRight size={15} /></button>}>{handovers.loading && !handovers.data ? <Loading /> : incoming.length ? <div className="handover-list">{incoming.map((handover) => <HandoverCard key={handover.id} handover={handover} direction="incoming" onAction={() => navigate('/scan')} />)}</div> : <Empty title="No incoming handovers" detail="Requests addressed to you will appear here." />}</Panel>
        <Panel title="My keys" subtitle="Physical keys currently assigned to you" action={<button className="text-button" onClick={() => navigate('/keys')}>View all <ChevronRight size={15} /></button>}>{keys.loading && !keys.data ? <Loading /> : mine.length ? <div className="key-list">{mine.slice(0, 4).map((key) => <KeyRow key={key.id} item={key} onClick={() => navigate('/scan')} />)}</div> : <Empty title="No keys assigned" detail="Your current custody will appear here." icon={<KeyRound size={26} />} />}</Panel>
      </div>
      <div className="side-stack"><div className="scan-promo"><div className="scan-promo-icon"><ScanLine size={29} /></div><div><span className="eyebrow">READY WHEN YOU ARE</span><h2>Scan a key to take action</h2><p>Use your device camera to verify the physical key and begin a secure handover.</p></div><button className="button button-light" onClick={() => navigate('/scan')}>Open QR scanner <ArrowRight size={17} /></button></div>
        <Panel title="Recent activity" action={<button className="text-button" onClick={() => navigate('/history')}>View history</button>}>{recent.length ? <div className="activity-list">{recent.map((handover) => <div className="activity-row" key={handover.id}><span className="activity-icon"><History size={17} /></span><div><strong>{handover.key?.name || 'Key handover'}</strong><small>{handover.senderId === user.id ? `To ${handover.recipient?.fullName || 'recipient'}` : `From ${handover.sender?.fullName || 'custodian'}`}</small></div><Status value={handover.status} /></div>)}</div> : <Empty title="No activity yet" />}</Panel>
        <Panel title="Notifications" action={<button className="text-button" onClick={() => navigate('/notifications')}>View all</button>}>{(notices.data?.notifications || []).length ? <div className="mini-notices">{notices.data!.notifications.slice(0, 3).map((item) => <div className="mini-notice" key={item.id}><Bell size={16} /><div><strong>{item.title}</strong><small>{localDate(item.createdAt)}</small></div></div>)}</div> : <Empty title="You're all caught up" />}</Panel>
      </div>
    </div>
  </>;
}

function Metric({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number; tone: string }) { return <div className="metric-card"><span className={`metric-icon metric-${tone}`}>{icon}</span><div><span>{label}</span><strong>{value.toString().padStart(2, '0')}</strong></div></div>; }

function KeyRow({ item, onClick }: { item: KeyAsset; onClick: () => void }) { return <button className="key-row" onClick={onClick}><span className="key-row-icon"><KeyRound size={20} /></span><span className="key-row-text"><strong>{item.name}</strong><small>{item.keyCode} · {item.category?.name || 'Key'}</small></span><Status value={item.status} /><ChevronRight size={18} className="row-chevron" /></button>; }

function HandoverCard({ handover, direction, onAction }: { handover: Handover; direction: 'incoming' | 'outgoing'; onAction: () => void }) { return <div className="handover-card"><div className="handover-card-top"><span className="key-row-icon"><KeyRound size={20} /></span><div><strong>{handover.key?.name || 'Key handover'}</strong><small>{handover.key?.keyCode || handover.keyId}</small></div><Countdown expiresAt={handover.expiresAt} compact /></div><div className="handover-card-bottom"><span>{direction === 'incoming' ? `From ${handover.sender?.fullName || 'custodian'}` : `To ${handover.recipient?.fullName || 'recipient'}`}</span><button className="text-button" onClick={onAction}>{direction === 'incoming' ? 'Scan to accept' : 'Scan to review'} <ArrowRight size={14} /></button></div></div>; }

export function MyKeys() {
  const { user, navigate, flash } = useApp();
  const keys = useData<KeysResponse>('/keys');
  const [query, setQuery] = useState('');
  const [reportKey, setReportKey] = useState<KeyAsset | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = (keys.data?.keys || []).filter((key) => key.custodianId === user.id && `${key.name} ${key.keyCode} ${key.category?.name || ''}`.toLowerCase().includes(query.toLowerCase()));

  async function reportMissing(event: FormEvent) {
    event.preventDefault();
    if (!reportKey || !reportReason.trim()) return;
    setBusy(true);
    try {
      await post(`/keys/${reportKey.id}/report-lost`, { reason: reportReason.trim() });
      flash(`${reportKey.name} was flagged missing. Administrators were notified.`);
      setReportKey(null);
      setReportReason('');
      await keys.reload();
    } catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not report the key missing.', 'error'); }
    finally { setBusy(false); }
  }

  return <>
    <PageHead eyebrow="MY CUSTODY" title="My keys" description="Keys currently recorded under your custody. Scan the physical QR code to hand one over." action={<button className="button button-primary" onClick={() => navigate('/scan')}><ScanLine size={18} /> Scan a key</button>} />
    <Panel>
      <div className="toolbar"><div className="search-field"><Search size={18} /><input aria-label="Search my keys" placeholder="Search by key name or ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="toolbar-count">{mine.length} {mine.length === 1 ? 'key' : 'keys'}</span></div>
      {keys.error && <ErrorBox message={keys.error} onRetry={keys.reload} />}
      {keys.loading && !keys.data ? <Loading /> : mine.length ? <div className="inventory-grid">{mine.map((key) => <article className="inventory-card" key={key.id}>
        <div className="inventory-card-top"><span className="key-row-icon"><KeyRound size={23} /></span><Status value={key.status} /></div>
        <h3>{key.name}</h3><div className="muted">{key.keyCode}</div>
        <dl><div><dt>Category</dt><dd>{key.category?.name || '—'}</dd></div><div><dt>Branch</dt><dd>{key.branch?.name || '—'}</dd></div><div><dt>Department</dt><dd>{key.department?.name || '—'}</dd></div></dl>
        <div className="inventory-card-actions">
          {key.status === 'ASSIGNED' && <button className="button button-outline card-action" onClick={() => navigate('/scan')}>Scan to hand over <ArrowRight size={16} /></button>}
          {key.status !== 'LOST_MISSING' && key.status !== 'PENDING_HANDOVER' && <button className="button button-outline card-action" onClick={() => { setReportKey(key); setReportReason(''); }}><ShieldAlert size={16} /> Report missing</button>}
        </div>
      </article>)}</div> : <Empty title={query ? 'No matching keys' : 'No keys in custody'} detail={query ? 'Try another search term.' : 'Assigned keys will appear here.'} />}
    </Panel>
    {reportKey && <div className="modal-backdrop" role="presentation" onMouseDown={() => setReportKey(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="report-missing-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setReportKey(null)} aria-label="Close"><X size={20} /></button>
        <div className="modal-icon"><ShieldAlert size={23} /></div>
        <h2 id="report-missing-title">Report key missing</h2>
        <p>Flag <strong>{reportKey.name}</strong> ({reportKey.keyCode}) as missing and alert administrators. Your custody record remains visible for investigation.</p>
        <form onSubmit={reportMissing}>
          <Field htmlFor="missing-key-reason" label="What happened?"><textarea id="missing-key-reason" required maxLength={500} rows={4} value={reportReason} onChange={(event) => setReportReason(event.target.value)} placeholder="When and where was the key last verified?" /></Field>
          <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setReportKey(null)}>Cancel</button><button className="button button-primary" type="submit" disabled={busy || !reportReason.trim()}>Report missing</button></div>
        </form>
      </div>
    </div>}
  </>;
}

function parseQrToken(raw: string) {
  const value = raw.trim();
  if (value.toUpperCase().startsWith('BKMS:')) return value.slice(5).trim();
  return value;
}

export function ScanPage({ initialCode }: { initialCode: string }) {
  const { user, flash, navigate } = useApp();
  const [manual, setManual] = useState(initialCode);
  const [scanToken, setScanToken] = useState('');
  const [key, setKey] = useState<KeyAsset | null>(null);
  const [action, setAction] = useState<'handover' | 'takeover' | 'none'>('none');
  const [pending, setPending] = useState<Handover | null>(null);
  const [employees, setEmployees] = useState<User[]>([]);
  const [recipientId, setRecipientId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirmPhysical, setConfirmPhysical] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const scannedRef = useRef(false);

  useEffect(() => () => { controlsRef.current?.stop(); }, []);
  useEffect(() => { if (initialCode) void lookup(parseQrToken(initialCode)); }, [initialCode]);

  async function lookup(token: string) {
    if (!token) { setError('Enter or scan a QR code.'); return; }
    setBusy(true); setError(''); setScanToken(token); setKey(null); setPending(null); setEmployees([]); setRecipientId(''); setConfirmPhysical(false);
    try {
      const result = await api<{ key: KeyAsset; availableAction: 'handover' | 'takeover' | 'none'; pendingHandover?: Handover | null }>(`/keys/scan/${encodeURIComponent(token)}`);
      setKey(result.key); setAction(result.availableAction); setPending(result.pendingHandover || null);
      if (result.availableAction === 'handover') {
        const eligible = await api<{ employees: User[] }>(`/keys/${encodeURIComponent(result.key.id)}/eligible-recipients`);
        setEmployees(eligible.employees);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to verify the key.'); }
    finally { setBusy(false); }
  }

  async function openCamera() {
    setError(''); setCameraOpen(true); scannedRef.current = false;
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      if (!videoRef.current) throw new Error('Camera view unavailable.');
      const { BrowserQRCodeReader } = await import('@zxing/browser');
      const reader = new BrowserQRCodeReader();
      controlsRef.current = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
        if (result && !scannedRef.current) {
          scannedRef.current = true;
          const token = parseQrToken(result.getText());
          setManual(token); closeCamera(); void lookup(token);
        }
      });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Camera access failed. Use manual entry instead.'); setCameraOpen(false); }
  }
  function closeCamera() { controlsRef.current?.stop(); controlsRef.current = null; setCameraOpen(false); }
  async function initiate(event: FormEvent) {
    event.preventDefault(); if (!key || !recipientId || !confirmPhysical) return;
    setBusy(true); setError('');
    try { await post('/handovers', { keyId: key.id, recipientId, scanToken, remarks: remarks.trim() || undefined }); flash('Handover started. The recipient has five minutes to scan and accept.'); await lookup(scanToken); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start handover.'); }
    finally { setBusy(false); }
  }
  async function accept() {
    if (!pending || !confirmPhysical) return;
    setBusy(true); setError('');
    try { await post(`/handovers/${pending.id}/accept`, { scanToken, confirmedPhysicalExchange: true }); flash('Key custody transferred and recorded.'); navigate('/keys'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not accept handover.'); await lookup(scanToken); }
    finally { setBusy(false); }
  }
  async function cancel() {
    if (!pending || !cancelReason.trim()) return;
    setBusy(true); setError('');
    try { await post(`/handovers/${pending.id}/cancel`, { reason: cancelReason.trim() }); flash('Handover cancelled. Custody remains with you.'); await lookup(scanToken); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not cancel handover.'); }
    finally { setBusy(false); }
  }

  const isSender = pending?.senderId === user.id;
  return <><PageHead eyebrow="VERIFY PHYSICAL KEY" title="Scan QR code" description="Scan the QR label attached to the physical key. Your account and bank permissions are checked by the server." />
    <div className="scan-layout"><div className="scan-main"><Panel className="scan-panel"><div className="scanner-illustration"><span className="scanner-corner corner-tl" /><span className="scanner-corner corner-tr" /><span className="scanner-corner corner-bl" /><span className="scanner-corner corner-br" />{cameraOpen ? <video ref={videoRef} autoPlay muted playsInline aria-label="Camera QR scanner" /> : <div><QrCode size={67} strokeWidth={1.25} /><span>Point your camera at a key QR code</span></div>}</div><div className="scanner-actions">{cameraOpen ? <button className="button button-outline" onClick={closeCamera}><X size={18} /> Close camera</button> : <button className="button button-primary" onClick={openCamera}><Camera size={18} /> Open camera scanner</button>}</div><div className="divider-label"><span>or enter code manually</span></div><form onSubmit={(event) => { event.preventDefault(); void lookup(parseQrToken(manual)); }} className="manual-form"><input aria-label="QR code" placeholder="BKMS:…" value={manual} onChange={(event) => setManual(event.target.value)} /><button className="button button-outline" disabled={busy || !manual.trim()} type="submit">Verify key</button></form><p className="scan-note"><ShieldCheck size={16} /> A QR code identifies a key. It does not grant permission to transfer it.</p></Panel>
      {error && <ErrorBox message={error} />}{busy && !key && <Loading label="Verifying key" />}
      {key && <Panel title="Verified key" subtitle="Details from the bank server" className="verified-panel"><div className="verified-key-head"><span className="key-row-icon large"><KeyRound size={26} /></span><div><h3>{key.name}</h3><p>{key.keyCode} · {key.category?.name || 'Key'}</p></div><Status value={pending ? 'PENDING_TAKEOVER' : key.status} /></div><div className="detail-grid"><div><span>Branch</span><strong>{key.branch?.name || '—'}</strong></div><div><span>Department</span><strong>{key.department?.name || '—'}</strong></div><div><span>Current custodian</span><strong>{key.custodian?.fullName || 'Unassigned'}</strong></div><div><span>Staff number</span><strong>{key.custodian?.staffNumber || '—'}</strong></div></div>
        {pending && <div className="pending-details"><div className="pending-details-top"><strong>Pending handover</strong><Countdown expiresAt={pending.expiresAt} /></div><div className="detail-grid"><div><span>From</span><strong>{pending.sender?.fullName || 'Custodian'}</strong></div><div><span>To</span><strong>{pending.recipient?.fullName || 'Recipient'}</strong></div><div><span>Started</span><strong>{localDate(pending.initiatedAt)}</strong></div><div><span>Approval</span><strong>{titleCase(pending.approvalStatus || 'Not required')}</strong></div></div></div>}
        {action === 'handover' && !pending && <form className="action-form" onSubmit={initiate}><h3>Hand over this key</h3><p>Select the authorized employee who will physically receive it.</p><Field htmlFor="recipient" label="Receiving employee"><select id="recipient" value={recipientId} onChange={(event) => setRecipientId(event.target.value)} required><option value="">Select recipient</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.staffNumber}</option>)}</select></Field>{employees.length === 0 && <p className="form-note">No eligible recipients are available for this key. Contact your administrator.</p>}<Field htmlFor="remarks" label="Remarks (optional)"><textarea id="remarks" rows={3} value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Relevant handover details" /></Field><label className="checkbox-row"><input type="checkbox" checked={confirmPhysical} onChange={(event) => setConfirmPhysical(event.target.checked)} /> I confirm this handover represents an actual physical key exchange.</label><button className="button button-primary" type="submit" disabled={busy || !recipientId || !confirmPhysical}>Start five-minute handover <ArrowRight size={17} /></button></form>}
        {action === 'takeover' && pending && <div className="action-form"><h3>Take over this key</h3><p>Confirm only after you physically receive this exact key from {pending.sender?.fullName || 'the current custodian'}.</p><label className="checkbox-row"><input type="checkbox" checked={confirmPhysical} onChange={(event) => setConfirmPhysical(event.target.checked)} /> I have physically received this key and verified its QR label.</label><button className="button button-primary" disabled={busy || !confirmPhysical} onClick={accept}><Check size={18} /> Take over key</button></div>}
        {isSender && pending && <div className="action-form cancel-form"><h3>Cancel pending handover</h3><Field htmlFor="cancel-reason" label="Cancellation reason"><input id="cancel-reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Reason for cancellation" /></Field><button className="button button-danger-outline" disabled={busy || !cancelReason.trim()} onClick={cancel}>Cancel handover</button></div>}
        {action === 'none' && !isSender && <div className="info-callout"><ShieldAlert size={18} /><span>No transfer action is available for your account and this key right now.</span></div>}
      </Panel>}
    </div><div className="scan-side"><div className="help-card"><div className="help-card-icon"><CircleHelp size={21} /></div><h3>How it works</h3><ol><li>Scan the QR label on the physical key.</li><li>Review the key and current custodian.</li><li>Confirm the handover or takeover while online.</li></ol><p>Only the current custodian can hand over. Only the named recipient can accept within five minutes.</p></div></div></div>
  </>;
}

export function HistoryPage() {
  const { user } = useApp();
  const transactions = useData<HandoversResponse>('/handovers');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [direction, setDirection] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filtered = (transactions.data?.handovers || []).filter((item) => {
    const date = localIsoDate(item.initiatedAt);
    return (!search || `${item.key?.name || ''} ${item.key?.keyCode || ''}`.toLowerCase().includes(search.toLowerCase()))
      && (!status || item.status === status) && (!direction || (direction === 'incoming' ? item.recipientId === user.id : item.senderId === user.id))
      && (!from || date >= from) && (!to || date <= to);
  });
  return <><PageHead eyebrow="PERSONAL AUDIT HISTORY" title="Transaction history" description="Review every handover involving your account. Times are shown in Sri Lanka time." /><Panel><div className="filters"><div className="search-field"><Search size={17} /><input aria-label="Search by key" placeholder="Key name or ID" value={search} onChange={(event) => setSearch(event.target.value)} /></div><select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{['PENDING_TAKEOVER','COMPLETED','EXPIRED','CANCELLED'].map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><select aria-label="Filter by direction" value={direction} onChange={(event) => setDirection(event.target.value)}><option value="">All directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select><input aria-label="From date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /><input aria-label="To date" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></div>{transactions.error && <ErrorBox message={transactions.error} onRetry={transactions.reload} />}{transactions.loading && !transactions.data ? <Loading /> : filtered.length ? <div className="table-wrap"><table><thead><tr><th>Key</th><th>Direction</th><th>Other employee</th><th>Started</th><th>Status</th><th>Completed</th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><strong>{item.key?.name || 'Key'}</strong><small>{item.key?.keyCode || item.keyId}</small></td><td>{item.senderId === user.id ? 'Outgoing' : 'Incoming'}</td><td>{item.senderId === user.id ? item.recipient?.fullName || '—' : item.sender?.fullName || '—'}</td><td>{localDate(item.initiatedAt)}</td><td><Status value={item.status} /></td><td>{localDate(item.completedAt)}</td></tr>)}</tbody></table></div> : <Empty title="No transactions match" detail="Try adjusting your filters." />}</Panel></>;
}

export function NotificationsPage() {
  const { flash } = useApp();
  const notices = useData<NoticesResponse>('/notifications');
  const [busyId, setBusyId] = useState('');
  async function markRead(id: string) { setBusyId(id); try { await post(`/notifications/${id}/read`); await notices.reload(); } catch (cause) { flash(cause instanceof Error ? cause.message : 'Could not mark as read.', 'error'); } finally { setBusyId(''); } }
  return <><PageHead eyebrow="STAY INFORMED" title="Notifications" description="Updates about key movements, approvals, and security events." />{notices.error && <ErrorBox message={notices.error} onRetry={notices.reload} />}{notices.loading && !notices.data ? <Loading /> : <Panel>{(notices.data?.notifications || []).length ? <div className="notice-list">{notices.data!.notifications.map((notice) => <article key={notice.id} className={`notice-row ${notice.readAt ? '' : 'notice-unread'}`}><span className="notice-icon"><Bell size={20} /></span><div><h3>{notice.title}</h3><p>{notice.message}</p><small>{localDate(notice.createdAt)}</small></div>{!notice.readAt && <button className="text-button" disabled={busyId === notice.id} onClick={() => markRead(notice.id)}>Mark read</button>}</article>)}</div> : <Empty title="All caught up" detail="Notifications will appear here when something needs your attention." />}</Panel>}</>;
}

export function ProfilePage() {
  const { user, logout, flash, refreshMe } = useApp();
  const [secret, setSecret] = useState('');
  const [otpUri, setOtpUri] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function setupMfa() { setBusy(true); setError(''); try { const result = await post<{ secret: string; otpauthUrl?: string; otpauthUri?: string }>('/auth/mfa/setup'); setSecret(result.secret); setOtpUri(result.otpauthUrl || result.otpauthUri || ''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start MFA setup.'); } finally { setBusy(false); } }
  async function enableMfa(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); try { await post('/auth/mfa/enable', { code }); await refreshMe(); setSecret(''); setOtpUri(''); setCode(''); flash('Multi-factor authentication is enabled.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid code.'); } finally { setBusy(false); } }
  return <><PageHead eyebrow="YOUR ACCOUNT" title="Profile & security" description="Your verified identity is used to authorize key custody actions." /><div className="profile-grid"><Panel title="Employee profile"><div className="profile-header"><span className="profile-avatar">{initials(user.fullName)}</span><div><h3>{user.fullName}</h3><p>Staff {user.staffNumber}</p><Status value={user.status} /></div></div><div className="profile-details"><div><span>Role</span><strong>{titleCase(user.role)}</strong></div><div><span>Branch</span><strong>{user.branch?.name || '—'}</strong></div><div><span>Department</span><strong>{user.department?.name || '—'}</strong></div><div><span>Staff number</span><strong>{user.staffNumber}</strong></div></div><button className="button button-outline" onClick={logout}><LogOut size={17} /> Sign out</button></Panel><div className="profile-stack"><PasswordChangePanel /><Panel title="Multi-factor authentication" subtitle="Protect your account with an authenticator app"><div className="security-row"><span className="security-icon"><Fingerprint size={22} /></span><div><strong>Authenticator app</strong><p>{user.mfaEnabled ? 'Enabled for this account' : user.role === 'ADMIN' ? 'Required for administrator access' : 'Add an extra sign-in check'}</p></div><Status value={user.mfaEnabled ? 'ACTIVE' : 'PENDING'} /></div>{!user.mustChangePassword && !user.mfaEnabled && !secret && <button className="button button-primary" onClick={setupMfa} disabled={busy}>Set up authenticator <ArrowRight size={16} /></button>}{secret && <form onSubmit={enableMfa} className="mfa-setup"><p>Add this key to your authenticator app, then enter its current six-digit code. Keep the key private.</p><div className="mfa-secret">{secret}</div>{otpUri && <a href={otpUri} className="text-button">Open in authenticator app <ArrowUpRight size={14} /></a>}<Field htmlFor="mfa-verify" label="Verification code"><input id="mfa-verify" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} placeholder="6-digit code" /></Field><button className="button button-primary" type="submit" disabled={busy}>Enable MFA</button></form>}{error && <ErrorBox message={error} />}</Panel><Panel title="Account help"><div className="help-list"><div><ShieldCheck size={19} /><span>All key actions are tied to your staff identity and retained in the audit trail.</span></div><div><Smartphone size={19} /><span>Use your bank-approved network when scanning and transferring keys.</span></div><div><CircleHelp size={19} /><span>For password recovery or account access changes, contact your bank administrator.</span></div></div></Panel></div></div></>;
}

function PasswordChangePanel() {
  const { user, refreshMe, flash } = useApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function change(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) { setError('New passwords do not match.'); return; }
    setBusy(true);
    try {
      await post('/auth/password/change', { currentPassword, newPassword, ...(user.mfaEnabled ? { code: mfaCode.trim() } : {}) });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setMfaCode('');
      await refreshMe();
      flash('Password changed. Other sessions were signed out.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not change password.'); }
    finally { setBusy(false); }
  }

  return <Panel title={user.mustChangePassword ? 'Change your temporary password' : 'Change password'} subtitle="Use a unique password of at least 12 characters">
    {user.mustChangePassword && <div className="info-callout"><ShieldAlert size={18} /><span>Your administrator issued a temporary password. Change it before using BKMS.</span></div>}
    <form onSubmit={change} className="password-change-form">
      <Field htmlFor="current-password" label="Current password"><input id="current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></Field>
      <Field htmlFor="new-password" label="New password"><input id="new-password" type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></Field>
      <Field htmlFor="confirm-new-password" label="Confirm new password"><input id="confirm-new-password" type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></Field>
      {user.mfaEnabled && <Field htmlFor="password-mfa-code" label="Authenticator code"><input id="password-mfa-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} /></Field>}
      {error && <ErrorBox message={error} />}
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Change password'}</button>
    </form>
  </Panel>;
}
