import { useState, type FormEvent } from 'react';
import { Radar, PackageSearch, Store, Clapperboard, Rocket, ShieldCheck } from 'lucide-react';
import { post } from '../lib/api';
import { Button, TextField, Notice } from '../components/ui';
import { Logo } from '../components/Shell';

const STAGES = [
  { icon: Radar, name: 'Discover', text: 'Ads grouped into products, every number tagged with its source.' },
  { icon: PackageSearch, name: 'Source', text: 'Supplier matches and exact unit economics, to the cent.' },
  { icon: Store, name: 'Build', text: 'A store draft written from the product and supplier facts.' },
  { icon: Clapperboard, name: 'Create', text: 'Original ad concepts, rendered to video in four formats.' },
  { icon: Rocket, name: 'Launch', text: 'Campaign drafts that publish only after you authorize the spend.' },
];

export function AuthPage({ setup, allowSignup, onDone }: { setup: boolean; allowSignup: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<'signin' | 'signup'>(setup ? 'signup' : 'signin');
  const [form, setForm] = useState({ name: '', email: '', password: '', orgName: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      if (mode === 'signup') await post('/api/auth/signup', { name: form.name, email: form.email, password: form.password, orgName: form.orgName || undefined });
      else await post('/api/auth/signin', { email: form.email, password: form.password });
      // Signing in to approve a connector (ChatGPT, Claude…): go back to the approval screen. Only that path is allowed.
      const next = new URLSearchParams(window.location.search).get('next');
      if (next && next.startsWith('/oauth/authorize?')) { window.location.assign(next); return; }
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  return (
    <div className="auth">
      <section className="auth-form">
        <div className="row" style={{ gap: 12 }}><Logo size={32} /><span style={{ font: 'var(--t-title-m)' }}>CommerceForge</span></div>
        <div>
          <h1 style={{ font: 'var(--t-headline)', margin: 0, letterSpacing: '-0.02em' }}>{setup ? 'Set up this workspace' : mode === 'signin' ? 'Sign in' : 'Create an account'}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>{setup ? 'The first account becomes the administrator of this instance.' : 'From ad research to an authorized campaign, in one workspace.'}</p>
        </div>
        <form onSubmit={submit} noValidate>
          {mode === 'signup' && <TextField label="Your name" autoComplete="name" required value={form.name} onChange={set('name')} />}
          <TextField label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
          <TextField label="Password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={mode === 'signup' ? 10 : 1} value={form.password} onChange={set('password')} hint={mode === 'signup' ? 'At least 10 characters.' : undefined} />
          {mode === 'signup' && <TextField label="Workspace name" placeholder="Optional" value={form.orgName} onChange={set('orgName')} />}
          {error && <Notice tone="error">{error}</Notice>}
          <Button variant="filled" size="lg" type="submit" loading={busy}>{mode === 'signin' ? 'Sign in' : 'Create account'}</Button>
          {!setup && allowSignup && (
            <p className="muted small" style={{ margin: 0 }}>
              {mode === 'signin' ? 'New here? ' : 'Have an account? '}
              <button type="button" className="btn text sm" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); }}>{mode === 'signin' ? 'Create an account' : 'Sign in'}</button>
            </p>
          )}
        </form>
      </section>
      <aside className="auth-side" aria-label="What CommerceForge does">
        <span className="eyebrow">Five stages, one project</span>
        <ol className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, maxWidth: 520 }}>
          {STAGES.map((s, i) => (
            <li key={s.name} className="card pad row top" style={{ gap: 16 }}>
              <span className="avatar" style={{ width: 40, height: 40, borderRadius: 12 }}><s.icon size={20} aria-hidden /></span>
              <div><div style={{ font: 'var(--t-title-s)' }}><span className="muted num">{i + 1}</span>&nbsp; {s.name}</div><div className="muted">{s.text}</div></div>
            </li>
          ))}
        </ol>
        <div className="row muted small" style={{ gap: 8 }}><ShieldCheck size={16} aria-hidden />Nothing is published or spent without your explicit authorization.</div>
      </aside>
    </div>
  );
}
