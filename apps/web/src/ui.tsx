import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Inbox, LoaderCircle } from 'lucide-react';

export function localDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-LK', { timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function localDay(value?: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-LK', { timeZone: 'Asia/Colombo', dateStyle: 'medium' }).format(new Date(value));
}

export function localIsoDate(value: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((item) => item.type === name)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function titleCase(value?: string | null): string {
  if (!value) return '—';
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function Status({ value }: { value?: string | null }) {
  const normalized = (value || '').toUpperCase();
  const tone = normalized === 'COMPLETED' || normalized === 'ACTIVE' || normalized === 'ASSIGNED' || normalized === 'APPROVED' ? 'success'
    : normalized.includes('PENDING') || normalized.includes('UNASSIGNED') ? 'warning'
    : normalized.includes('EXPIRED') || normalized.includes('REJECTED') || normalized.includes('LOST') || normalized.includes('SUSPENDED') ? 'danger' : 'neutral';
  return <span className={`status status-${tone}`}><span className="status-dot" />{titleCase(value)}</span>;
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return <nav className="pager" aria-label="Table pages">
    <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1}>Previous</button>
    <span>Page {page} of {pages}</span>
    <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pages}>Next</button>
  </nav>;
}

export function Countdown({ expiresAt, compact = false }: { expiresAt: string; compact?: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const remaining = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  const display = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  return <span className={`countdown ${remaining <= 60 ? 'countdown-urgent' : ''} ${compact ? 'countdown-compact' : ''}`} title={`Expires ${localDate(expiresAt)}`}><Clock3 size={compact ? 15 : 19} />{display}</span>;
}

export function Empty({ title = 'Nothing here yet', detail, icon }: { title?: string; detail?: string; icon?: ReactNode }) {
  return <div className="empty"><span className="empty-icon">{icon || <Inbox size={26} />}</span><strong>{title}</strong>{detail && <p>{detail}</p>}</div>;
}

export function Loading({ label = 'Loading' }: { label?: string }) { return <div className="loading"><LoaderCircle className="spin" size={23} />{label}…</div>; }

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="error-box" role="alert"><AlertCircle size={19} /><span>{message}</span>{onRetry && <button className="text-button" onClick={onRetry}>Try again</button>}</div>;
}

export function SuccessBox({ message }: { message: string }) { return <div className="success-box" role="status"><CheckCircle2 size={19} />{message}</div>; }

export function PageHead({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-head"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="page-head-action">{action}</div>}</div>;
}

export function Panel({ title, subtitle, action, children, className = '' }: { title?: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{(title || action) && <div className="panel-head"><div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>{action}</div>}{children}</section>;
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return <div className="field"><label htmlFor={htmlFor}>{label}</label>{children}{hint && <small>{hint}</small>}</div>;
}

export function initials(value?: string): string { return (value || '?').split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase(); }
