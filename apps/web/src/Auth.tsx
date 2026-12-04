import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, Smartphone } from 'lucide-react';
import { ApiError, isDemoMode, post } from './api';
import { useData } from './hooks';
import type { DemoAccounts } from './demo';
import type { PublicMeta, User } from './types';
import { ErrorBox, Field, Loading, SuccessBox } from './ui';

export default function Auth({ onLogin, flash }: { onLogin: (user: User) => void; flash: (text: string, kind?: 'success' | 'error') => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [registered, setRegistered] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mfaNeeded, setMfaNeeded] = useState(false);
  const [staffNumber, setStaffNumber] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccounts | null>(null);
  const meta = useData<PublicMeta>('/meta/public');
  const demoBuild = import.meta.env.VITE_DEMO_MODE === 'true';

  useEffect(() => {
    if (import.meta.env.DEV || demoBuild) void import('./demo').then(({ demoAccounts: accounts }) => setDemoAccounts(accounts));
  }, []);

  function switchMode(next: 'login' | 'register') { setMode(next); setError(''); setRegistered(false); setMfaNeeded(false); }
  function useDemo(account: DemoAccounts[keyof DemoAccounts]) {
    switchMode('login');
    setStaffNumber(account.staffNumber);
    setPassword(account.password);
  }

  async function requestRecovery() {
    setError('');
    if (!staffNumber.trim()) { setError('Enter your staff number to request help.'); return; }
    setBusy(true);
    try {
      await post('/auth/password/recovery-request', { staffNumber: staffNumber.trim() });
      setResetRequested(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send the request.'); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (mode === 'register' && password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      if (mode === 'register') {
        await post('/auth/register', { fullName: fullName.trim(), staffNumber: staffNumber.trim(), branchId, departmentId, password });
        setRegistered(true); setPassword(''); setConfirmPassword('');
        flash('Registration sent for administrator approval.');
      } else {
        const result = await post<{ user: User }>('/auth/login', { staffNumber: staffNumber.trim(), password, ...(mfaCode ? { code: mfaCode.trim() } : {}) });
        onLogin(result.user);
      }
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 428 || cause.code === 'MFA_REQUIRED')) { setMfaNeeded(true); setError('Enter the code from your authenticator app to continue.'); }
      else setError(cause instanceof Error ? cause.message : 'Unable to complete your request.');
    } finally { setBusy(false); }
  }

  const availableDepartments = (meta.data?.departments || []).filter((department) => !branchId || department.branchId === branchId);
  return <div className="auth-layout">
    <div className="auth-story"><div className="auth-story-inner"><div className="auth-logo"><span className="brand-mark"><KeyRound size={25} /></span><span>BKMS</span></div><div className="auth-story-copy"><div className="auth-eyebrow"><span /> PHYSICAL KEY CUSTODY, ACCOUNTED FOR</div><h1>Every key.<br /><em>Every handover.</em><br />On record.</h1><p>Give your team a clear, secure way to track physical bank keys from one authorized custodian to the next.</p><div className="auth-story-points"><span><ShieldCheck size={18} /> Verified access</span><span><Smartphone size={18} /> Scan and confirm</span><span><LockKeyhole size={18} /> Complete audit trail</span></div></div><div className="auth-story-footer">BANK KEY MANAGEMENT SYSTEM <span>·</span> SECURE WORKSPACE</div></div><div className="auth-decoration auth-decoration-one" /><div className="auth-decoration auth-decoration-two" /></div>
    <div className="auth-form-side"><div className="auth-mobile-logo"><span className="brand-mark"><KeyRound size={22} /></span><strong>BKMS</strong></div><div className="auth-card"><div className="auth-card-icon"><KeyRound size={25} /></div><div className="eyebrow">WELCOME TO BKMS</div><h2>{mode === 'login' ? 'Sign in to your account' : 'Request employee access'}</h2><p className="auth-intro">{mode === 'login' ? 'Access your keys, handovers, and activity in one secure place.' : 'Your account will be available after an administrator verifies your details.'}</p>
      {registered ? <div className="registration-result"><CheckCircle2 size={36} /><h3>Request submitted</h3><p>Your registration is pending administrator approval. You can sign in once your account is active.</p><button className="button button-primary" onClick={() => switchMode('login')}>Return to sign in <ArrowRight size={17} /></button></div> : <form onSubmit={submit}>
        {mode === 'register' && <Field htmlFor="full-name" label="Full name"><input id="full-name" required autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Name as on staff record" /></Field>}
        <Field htmlFor="staff-number" label="Staff number"><input id="staff-number" required autoComplete="username" value={staffNumber} onChange={(event) => setStaffNumber(event.target.value)} placeholder="e.g. 10021" /></Field>
        {mode === 'register' && <div className="field-grid"><Field htmlFor="branch" label="Branch"><select id="branch" required value={branchId} onChange={(event) => { setBranchId(event.target.value); setDepartmentId(''); }}><option value="">Select branch</option>{meta.data?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field><Field htmlFor="department" label="Department"><select id="department" required value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} disabled={!branchId}><option value="">Select department</option>{availableDepartments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></Field></div>}
        {mode === 'register' && meta.loading && <Loading label="Loading branches" />}
        {mode === 'register' && meta.error && <ErrorBox message={meta.error} onRetry={meta.reload} />}
        <Field htmlFor="password" label="Password"><div className="password-input"><input id="password" required minLength={12} type={showPassword ? 'text' : 'password'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></Field>
        {mode === 'register' && <Field htmlFor="confirm-password" label="Confirm password"><input id="confirm-password" required minLength={12} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter your password" /></Field>}
        {mode === 'login' && mfaNeeded && <Field htmlFor="mfa-code" label="Authenticator code"><input id="mfa-code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} placeholder="6-digit code" /></Field>}
        {error && <ErrorBox message={error} />}
        <button className="button button-primary auth-submit" type="submit" disabled={busy || (mode === 'register' && (meta.loading || Boolean(meta.error)))}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in securely' : 'Submit registration'}<ArrowRight size={18} /></button>
      </form>}
      {!registered && <div className="auth-switch">{mode === 'login' ? 'New employee?' : 'Already approved?'} <button onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Request access' : 'Sign in'}</button></div>}
      {(import.meta.env.DEV || demoBuild || isDemoMode()) && demoAccounts && mode === 'login' && !registered && <div className="demo-login-section"><div><strong>Prototype demo accounts</strong><small>Handover sender, recipient, and administrator</small></div><div className="demo-login-buttons"><button type="button" onClick={() => useDemo(demoAccounts.sender)}>Sender demo <small>{demoAccounts.sender.staffNumber} / {demoAccounts.sender.password}</small></button><button type="button" onClick={() => useDemo(demoAccounts.recipient)}>Recipient demo <small>{demoAccounts.recipient.staffNumber} / {demoAccounts.recipient.password}</small></button><button type="button" onClick={() => useDemo(demoAccounts.admin)}>Admin demo <small>{demoAccounts.admin.staffNumber} / {demoAccounts.admin.password}</small></button></div></div>}
      {mode === 'login' && !registered && <p className="auth-help">{resetRequested ? 'If your account exists, an administrator will review the request.' : 'Forgot your password?'} <button type="button" className="text-button" onClick={requestRecovery} disabled={busy}>Request a reset</button></p>}
      {mode === 'register' && !registered && <SuccessBox message="Access is granted only after administrator approval." />}
    </div><div className="auth-form-footer">© {new Date().getFullYear()} BKMS <span>·</span> Authorized staff only</div></div>
  </div>;
}
