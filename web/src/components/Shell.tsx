import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, FolderKanban, Radar, Images, PlugZap, Settings, CreditCard, LogOut, Sun, Moon, Monitor, Menu, X, Sparkles } from 'lucide-react';
import { useSession } from '../lib/session';
import { post } from '../lib/api';
import { initials } from '../lib/format';
import { CreditsPrompt, useCredits, euros } from './credits';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/discover', label: 'Discover', icon: Radar },
  { to: '/assets', label: 'Asset library', short: 'Assets', icon: Images },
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

/** AI credit balance in the rail, hosted edition only. */
function CreditsChip() {
  const { me } = useSession();
  const q = useCredits();
  if (me.mode !== 'hosted' || !q.data?.enforced) return null;
  return <NavLink to="/settings/credits" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title="AI credits"><Sparkles size={20} aria-hidden /><span className="label num">{euros(q.data.totalMicro)} credits</span></NavLink>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { me, refresh } = useSession();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); document.getElementById('main')?.focus({ preventScroll: true }); }, [loc.pathname]);
  const signOut = async () => { await post('/api/auth/signout'); refresh(); };
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [loc.pathname]);
  useEffect(() => { if (!more) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [more]);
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
          <CreditsChip />
          <ThemeToggle />
          <div className="nav-item" style={{ cursor: 'default' }} title={me.user?.email}><span className="avatar" style={{ width: 24, height: 24, fontSize: 10 }}>{initials(me.user?.name ?? '?')}</span><span className="label ellipsis">{me.org?.name}</span></div>
          <button className="nav-item" onClick={signOut}><LogOut size={20} aria-hidden /><span className="label">Sign out</span></button>
        </div>
      </nav>
      <div className="main">
        <main id="main" className="content" tabIndex={-1}>{children}</main>
      </div>
      {me.mode === 'hosted' && <CreditsPrompt />}
      <nav className="mobile-bar" aria-label="Main">
        {NAV.slice(0, 4).map(n => <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : undefined} className={({ isActive }) => isActive ? 'active' : ''}><n.icon size={22} aria-hidden />{'short' in n ? n.short : n.label}</NavLink>)}
        <button type="button" className={more ? 'active' : ''} aria-expanded={more} aria-controls="more-sheet" onClick={() => setMore(m => !m)}>{more ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}More</button>
      </nav>
      {more && <>
        <div className="sheet-scrim" onClick={() => setMore(false)} aria-hidden />
        <div id="more-sheet" className="more-sheet" role="dialog" aria-label="More">
          <NavLink to="/integrations" className="nav-item"><PlugZap size={20} aria-hidden /><span className="label">Integrations</span></NavLink>
          <NavLink to="/settings" className="nav-item"><Settings size={20} aria-hidden /><span className="label">Settings</span></NavLink>
          <NavLink to="/billing" className="nav-item"><CreditCard size={20} aria-hidden /><span className="label">{me.mode === 'hosted' ? 'Plan & billing' : 'Plan'}</span></NavLink>
          <div className="nav-sep" />
          <ThemeToggle />
          <button className="nav-item" onClick={signOut}><LogOut size={20} aria-hidden /><span className="label">Sign out of {me.org?.name}</span></button>
        </div>
      </>}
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
