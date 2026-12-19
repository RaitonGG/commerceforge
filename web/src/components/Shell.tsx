import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, FolderKanban, Radar, Images, PlugZap, Settings, CreditCard, LogOut, Sun, Moon, Monitor } from 'lucide-react';
import { useSession } from '../lib/session';
import { post } from '../lib/api';
import { initials } from '../lib/format';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/discover', label: 'Discover', icon: Radar },
  { to: '/assets', label: 'Asset library', icon: Images },
  { to: '/integrations', label: 'Integrations', icon: PlugZap },
];

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path d="M9 21.5V10.5h6.2a5.5 5.5 0 0 1 0 11H9z" fill="none" stroke="var(--on-primary)" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M17.5 16h5.5" stroke="var(--on-primary)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function ThemeToggle() {
  const [t, setT] = useState<string>(() => localStorage.getItem('cf-theme') ?? 'system');
  useEffect(() => {
    if (t === 'system') { delete document.documentElement.dataset.theme; localStorage.removeItem('cf-theme'); }
    else { document.documentElement.dataset.theme = t; localStorage.setItem('cf-theme', t); }
  }, [t]);
  const next = t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system';
  const Icon = t === 'light' ? Sun : t === 'dark' ? Moon : Monitor;
  return <button className="nav-item" onClick={() => setT(next)} aria-label={`Theme: ${t}. Switch to ${next}`}><Icon size={20} /><span className="label">Theme: {t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}</span></button>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { me, refresh } = useSession();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); document.getElementById('main')?.focus({ preventScroll: true }); }, [loc.pathname]);
  const signOut = async () => { await post('/api/auth/signout'); refresh(); };
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="rail" aria-label="Main">
        <Link to="/" className="brand"><Logo /><span>CommerceForge</span></Link>
        {NAV.map(n => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}><n.icon size={20} aria-hidden /><span className="label">{n.label}</span></NavLink>)}
        <div className="nav-sep" />
        <NavLink to="/settings" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}><Settings size={20} aria-hidden /><span className="label">Settings</span></NavLink>
        <NavLink to="/billing" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}><CreditCard size={20} aria-hidden /><span className="label">{me.mode === 'hosted' ? 'Plan & billing' : 'Plan'}</span></NavLink>
        <div className="rail-foot">
          <ThemeToggle />
          <div className="nav-item" style={{ cursor: 'default' }} title={me.user?.email}><span className="avatar" style={{ width: 24, height: 24, fontSize: 10 }}>{initials(me.user?.name ?? '?')}</span><span className="label ellipsis">{me.org?.name}</span></div>
          <button className="nav-item" onClick={signOut}><LogOut size={20} aria-hidden /><span className="label">Sign out</span></button>
        </div>
      </nav>
      <div className="main">
        <main id="main" className="content" tabIndex={-1}>{children}</main>
      </div>
      <nav className="mobile-bar" aria-label="Main">
        {[...NAV.slice(0, 4), { to: '/settings', label: 'Settings', icon: Settings }].map(n => <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : undefined} className={({ isActive }) => isActive ? 'active' : ''}><n.icon size={22} aria-hidden />{n.label.split(' ')[0]}</NavLink>)}
      </nav>
    </div>
  );
}

export function PageHead({ title, sub, actions, crumbs }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="grow">
        {crumbs && <div className="crumbs" style={{ marginBottom: 6 }}>{crumbs}</div>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </header>
  );
}
