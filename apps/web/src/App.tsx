import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  Activity, Bell, Building2, ChartNoAxesCombined, ClipboardList, History, House,
  KeyRound, Menu, Moon, ScanLine, Settings2, ShieldCheck, Sun, UsersRound, X
} from 'lucide-react';
import { api, isDemoMode, post, resetDemoData } from './api';
import type { User } from './types';
import { initials, Loading } from './ui';
import Auth from './Auth';
import { EmployeeHome, MyKeys, ScanPage, HistoryPage, ProfilePage, NotificationsPage } from './Employee';
import { AdminHome, EmployeesPage, AdminKeys, AdminTransactions, OrganisationPage, ReportsPage, AuditPage, SettingsPage } from './Admin';
import { AnalyticsPage } from './Analytics';

type Flash = { id: number; text: string; kind: 'success' | 'error' };
type AppContextType = {
  user: User;
  setUser: (user: User | null) => void;
  navigate: (path: string) => void;
  flash: (text: string, kind?: 'success' | 'error') => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
};
const AppContext = createContext<AppContextType | null>(null);
export function useApp() { const value = useContext(AppContext); if (!value) throw new Error('App context missing'); return value; }

const employeeNav = [
  { path: '/', label: 'Home', Icon: House }, { path: '/keys', label: 'My keys', Icon: KeyRound },
  { path: '/scan', label: 'Scan QR', Icon: ScanLine }, { path: '/history', label: 'History', Icon: History },
  { path: '/profile', label: 'Profile', Icon: UsersRound }
];
const adminNav = [
  { path: '/admin', label: 'Overview', Icon: ChartNoAxesCombined },
  { path: '/admin/employees', label: 'Employees', Icon: UsersRound },
  { path: '/admin/keys', label: 'Key inventory', Icon: KeyRound },
  { path: '/admin/transactions', label: 'Transactions', Icon: Activity },
  { path: '/admin/analytics', label: 'Analytics', Icon: ChartNoAxesCombined },
  { path: '/admin/organisation', label: 'Organisation', Icon: Building2 },
  { path: '/admin/reports', label: 'Reports', Icon: ClipboardList },
  { path: '/admin/audit', label: 'Audit trail', Icon: ShieldCheck },
  { path: '/admin/settings', label: 'Settings', Icon: Settings2 }
];

function currentPath() {
  const base = import.meta.env.BASE_URL;
  const pathname = window.location.pathname.startsWith(base)
    ? `/${window.location.pathname.slice(base.length)}`
    : window.location.pathname;
  return pathname + window.location.search;
}

function appUrl(path: string) {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
}

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [path, setPath] = useState(currentPath);
  const [flashes, setFlashes] = useState<Flash[]>([]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem('bkms-theme') === 'dark' ? 'dark' : 'light');
  const [menuOpen, setMenuOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const demoMode = isDemoMode();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('bkms-theme', theme);
  }, [theme]);
  useEffect(() => {
    const pop = () => setPath(currentPath());
    const updateNetwork = () => setOnline(navigator.onLine);
    window.addEventListener('popstate', pop);
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    return () => { window.removeEventListener('popstate', pop); window.removeEventListener('online', updateNetwork); window.removeEventListener('offline', updateNetwork); };
  }, []);
  useEffect(() => { api<{ user: User | null }>('/auth/me').then((result) => setUser(result.user)).catch(() => setUser(null)); }, []);

  function navigate(next: string) {
    window.history.pushState({}, '', appUrl(next));
    setPath(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function flash(text: string, kind: 'success' | 'error' = 'success') {
    const id = Date.now() + Math.random();
    setFlashes((items) => [...items, { id, text, kind }]);
    window.setTimeout(() => setFlashes((items) => items.filter((item) => item.id !== id)), 5200);
  }
  async function refreshMe() { const result = await api<{ user: User | null }>('/auth/me'); setUser(result.user); }
  async function logout() {
    try { await post('/auth/logout'); } catch { /* Clear local state even if the server session expired. */ }
    setUser(null); navigate('/');
  }
  async function resetDemo() {
    await resetDemoData();
    window.location.reload();
  }

  if (user === undefined) return <div className="boot-screen"><span className="brand-mark"><KeyRound size={28} /></span><Loading label="Securing your workspace" /></div>;
  if (!user) return <Auth onLogin={(next) => { setUser(next); navigate(next.role === 'ADMIN' ? '/admin' : '/'); }} flash={flash} />;

  const isAdmin = user.role === 'ADMIN';
  const nav = isAdmin ? adminNav : employeeNav;
  const route = path.split('?')[0];
  const effectiveRoute = user.mustChangePassword || (isAdmin && user.mfaSetupRequired) ? '/profile' : route;
  const title = nav.find((item) => item.path === effectiveRoute)?.label || (effectiveRoute === '/notifications' ? 'Notifications' : effectiveRoute === '/profile' ? 'Profile' : 'Workspace');
  let content: ReactNode;
  if (effectiveRoute === '/profile') content = <ProfilePage />;
  else if (effectiveRoute === '/notifications') content = <NotificationsPage />;
  else if (isAdmin) {
    switch (effectiveRoute) {
      case '/admin/employees': content = <EmployeesPage />; break;
      case '/admin/keys': content = <AdminKeys />; break;
      case '/admin/transactions': content = <AdminTransactions />; break;
      case '/admin/analytics': content = <AnalyticsPage />; break;
      case '/admin/organisation': content = <OrganisationPage />; break;
      case '/admin/reports': content = <ReportsPage />; break;
      case '/admin/audit': content = <AuditPage />; break;
      case '/admin/settings': content = <SettingsPage />; break;
      default: content = <AdminHome />;
    }
  } else {
    switch (effectiveRoute) {
      case '/keys': content = <MyKeys />; break;
      case '/scan': content = <ScanPage initialCode={new URLSearchParams(path.split('?')[1] || '').get('code') || ''} />; break;
      case '/history': content = <HistoryPage />; break;
      default: content = <EmployeeHome />;
    }
  }

  return <AppContext.Provider value={{ user, setUser, navigate, flash, refreshMe, logout }}>
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-top"><button className="brand" onClick={() => navigate(isAdmin ? '/admin' : '/')} aria-label="BKMS home"><span className="brand-mark"><KeyRound size={23} /></span><span><strong>BKMS</strong><small>Bank key management</small></span></button><button className="icon-button mobile-only" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={20} /></button></div>
        <div className="workspace-label">{isAdmin ? 'ADMIN WORKSPACE' : 'EMPLOYEE WORKSPACE'}</div>
        <nav className="sidebar-nav" aria-label="Main navigation">{nav.map(({ path: itemPath, label, Icon }) => <button key={itemPath} className={`nav-item ${effectiveRoute === itemPath ? 'nav-item-active' : ''}`} onClick={() => navigate(itemPath)}><Icon size={19} strokeWidth={1.9} /><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom"><div className="sidebar-security"><ShieldCheck size={20} /><span><strong>Secure custody</strong><small>Every transfer is recorded</small></span></div><button className="sidebar-user" onClick={() => navigate('/profile')}><span className="avatar">{initials(user.fullName)}</span><span><strong>{user.fullName}</strong><small>{user.staffNumber}</small></span></button></div>
      </aside>
      {menuOpen && <button className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <div className="main-column">
        <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-only" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={22} /></button><span className="breadcrumb">Workspace <span>/</span> <strong>{title}</strong></span></div><div className="topbar-right"><span className="connection-pill"><span className={demoMode ? 'demo-dot' : online ? 'online-dot' : 'offline-dot'} />{demoMode ? 'Demo data' : online ? 'Connected' : 'Offline'}</span><button className="icon-button" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}</button><button className="icon-button" aria-label="Notifications" onClick={() => navigate('/notifications')}><Bell size={19} /></button><button className="top-avatar" onClick={() => navigate('/profile')} aria-label="Open profile">{initials(user.fullName)}</button></div></header>
        {demoMode && <div className="demo-banner" role="status">DEMO MODE · Start with the sender, then sign in as the recipient to accept. Handover changes stay local. <a href={appUrl('/demo-qr.html')} target="_blank" rel="noreferrer">Open demo QR codes</a><button type="button" className="demo-reset" onClick={() => void resetDemo()}>Reset demo</button></div>}
        {!online && <div className="offline-banner">You are offline. Key handovers need an active connection to the bank server.</div>}
        {user.mustChangePassword ? <div className="setup-banner"><ShieldCheck size={18} /> Change your temporary password to continue.</div> : user.mfaSetupRequired && <div className="setup-banner"><ShieldCheck size={18} /> Set up multi-factor authentication to use the administrator workspace.</div>}
        <main className="page-content">{content}</main>
        <footer className="footer">BKMS <span>•</span> Bank key custody, recorded with accountability <span>•</span> Times shown in Sri Lanka time</footer>
      </div>
      {!isAdmin && <nav className="mobile-nav" aria-label="Mobile navigation">{employeeNav.map(({ path: itemPath, label, Icon }) => <button key={itemPath} className={`${effectiveRoute === itemPath ? 'mobile-nav-active' : ''} ${itemPath === '/scan' ? 'mobile-scan' : ''}`} onClick={() => navigate(itemPath)}><Icon size={22} strokeWidth={1.9} /><span>{label}</span></button>)}</nav>}
      {isAdmin && <nav className="mobile-nav admin-mobile-nav" aria-label="Mobile navigation">{adminNav.slice(0, 4).map(({ path: itemPath, label, Icon }) => <button key={itemPath} className={effectiveRoute === itemPath ? 'mobile-nav-active' : ''} onClick={() => navigate(itemPath)}><Icon size={22} /><span>{label}</span></button>)}<button onClick={() => setMenuOpen(true)}><Menu size={22} /><span>More</span></button></nav>}
      <div className="toast-stack" aria-live="polite">{flashes.map((item) => <div key={item.id} className={`toast toast-${item.kind}`}><span>{item.text}</span><button aria-label="Dismiss" onClick={() => setFlashes((items) => items.filter((entry) => entry.id !== item.id))}><X size={17} /></button></div>)}</div>
    </div>
  </AppContext.Provider>;
}
