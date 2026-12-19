import { useState } from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2, UserPlus, ShieldAlert, Bot, Copy } from 'lucide-react';
import { get, put, post, del } from '../lib/api';
import { PageHead } from '../components/Shell';
import { Button, Badge, Notice, PageLoading, ErrorState, TextField, Switch, Dialog, useErrorToast, useToast } from '../components/ui';
import { useSession } from '../lib/session';
import { ago } from '../lib/format';

const TABS = [
  { id: 'account', label: 'Account' }, { id: 'workspace', label: 'Workspace' }, { id: 'ai', label: 'AI models' }, { id: 'members', label: 'Members' }, { id: 'agents', label: 'Agents (MCP)' },
  { id: 'data', label: 'Data and activity' }, { id: 'affiliates', label: 'Referral programs', admin: true }, { id: 'instance', label: 'Instance', admin: true },
];

export default function Settings() {
  const { tab = 'workspace' } = useParams();
  const { me } = useSession();
  const tabs = TABS.filter(t => !t.admin || me.user?.isInstanceAdmin);
  const q = useQuery({ queryKey: ['settings'], queryFn: () => get('/api/settings') });
  return (
    <>
      <PageHead title="Settings" />
      <nav className="tabs tabs-scroll" aria-label="Settings sections">{tabs.map(t => <NavLink key={t.id} to={`/settings/${t.id}`} className={({ isActive }) => isActive || (t.id === 'workspace' && tab === 'workspace') ? 'active' : ''} role="tab" aria-selected={tab === t.id}>{t.label}</NavLink>)}</nav>
      {q.isLoading ? <PageLoading /> : q.error ? <ErrorState error={q.error} /> : (
        <div style={{ maxWidth: 760 }}>
          {tab === 'account' && <Account />}
          {tab === 'workspace' && <Workspace s={q.data} />}
          {tab === 'ai' && <Ai s={q.data} />}
          {tab === 'members' && <Members />}
          {tab === 'agents' && <Agents />}
          {tab === 'data' && <Data />}
          {tab === 'affiliates' && me.user?.isInstanceAdmin && <Affiliates />}
          {tab === 'instance' && me.user?.isInstanceAdmin && <Instance />}
        </div>
      )}
    </>
  );
}

function Workspace({ s }: { s: any }) {
  const [name, setName] = useState(s.org.name);
  const [market, setMarket] = useState(s.defaults.market);
  const [currency, setCurrency] = useState(s.defaults.currency);
  const qc = useQueryClient(); const toast = useToast(); const onError = useErrorToast();
  const { refresh } = useSession();
  const m = useMutation({ mutationFn: () => put('/api/settings/org', { name, defaults: { market: market.toUpperCase(), currency: currency.toUpperCase() } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); refresh(); toast({ text: 'Saved' }); }, onError });
  return (
    <section className="card"><div className="card-body stack lg">
      <TextField label="Workspace name" value={name} maxLength={100} onChange={e => setName(e.target.value)} />
      <div className="grid c2">
        <TextField label="Default market (country code)" value={market} maxLength={2} onChange={e => setMarket(e.target.value.toUpperCase())} hint="New projects start with this market, e.g. US, DE." />
        <TextField label="Default currency" value={currency} maxLength={3} onChange={e => setCurrency(e.target.value.toUpperCase())} hint="ISO code, e.g. USD, EUR." />
      </div>
      <div><Button variant="filled" loading={m.isPending} onClick={() => m.mutate()}>Save</Button></div>
    </div></section>
  );
}

function Ai({ s }: { s: any }) {
  const ai = s.ai;
  const [provider, setProvider] = useState<string | null>(ai.defaultProvider);
  const [model, setModel] = useState<string>(ai.defaultModel ?? '');
  const [consent, setConsent] = useState<boolean>(ai.sendProjectData);
  const ints = useQuery({ queryKey: ['integrations'], queryFn: () => get('/api/integrations') });
  const qc = useQueryClient(); const toast = useToast(); const onError = useErrorToast();
  const m = useMutation({ mutationFn: () => put('/api/settings/ai', { defaultProvider: provider, defaultModel: model || null, features: ai.features, sendProjectData: consent }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); toast({ text: 'Saved' }); }, onError });
  const connected = new Set((ints.data?.connections ?? []).filter((c: any) => c.status === 'connected' || c.status === 'configured').map((c: any) => c.info.id));
  const def = s.aiProviders.find((p: any) => p.id === provider);
  return (
    <div className="stack lg">
      <Notice tone="info">Without an AI model, CommerceForge writes stores and ad concepts with built-in templates. They are complete and editable, and nothing leaves your server.</Notice>
      <section className="card"><div className="card-body stack lg">
        <div className="field"><label htmlFor="ai-p">Model provider</label>
          <select id="ai-p" className="select" value={provider ?? ''} onChange={e => { setProvider(e.target.value || null); setModel(''); }}>
            <option value="">None — use templates</option>
            {s.aiProviders.map((p: any) => <option key={p.id} value={p.id}>{p.name}{connected.has(p.id) ? '' : ' (not connected)'}</option>)}
          </select>
        </div>
        {provider && <TextField label="Model" value={model} placeholder={def?.defaultModel} onChange={e => setModel(e.target.value)} hint={`Leave empty for ${def?.defaultModel}. Keys are added under Integrations.`} />}
        {provider && !connected.has(provider) && <Notice tone="warning">Add this provider's key under Integrations first, or generation falls back to templates.</Notice>}
        <div className="row top" style={{ gap: 14 }}>
          <Switch checked={consent} onChange={setConsent} label="Send project data to the AI provider" />
          <div className="stack" style={{ gap: 4 }}><b>Send project data to the AI provider</b><span className="small muted">Product details, supplier facts, prices and the text of saved reference ads are sent to the provider you choose to write drafts. Credentials and payment data are never sent. Off means templates only.</span></div>
        </div>
        <div><Button variant="filled" loading={m.isPending} onClick={() => m.mutate()}>Save</Button></div>
      </div></section>
    </div>
  );
}

function Members() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ['members'], queryFn: () => get('/api/members') });
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient(); const onError = useErrorToast();
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/members/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }), onError });
  if (q.isLoading) return <PageLoading />;
  return (
    <section className="card">
      <div className="card-head"><h3>Members</h3>{me.user?.role !== 'member' && <Button size="sm" variant="tonal" icon={<UserPlus size={16} />} onClick={() => setAdding(true)}>Add member</Button>}</div>
      <div className="list">
        {q.data.members.map((m: any) => (
          <div key={m.id} className="list-item">
            <div className="avatar" aria-hidden>{m.name.slice(0, 1).toUpperCase()}</div>
            <div className="grow"><div className="row"><b>{m.name}</b>{m.id === me.user?.id && <Badge tone="outline">You</Badge>}</div><div className="small muted">{m.email}</div></div>
            <Badge>{m.role}</Badge>
            {me.user?.role === 'owner' && m.id !== me.user?.id && <Button size="sm" variant="text" aria-label={`Remove ${m.name}`} icon={<Trash2 size={16} />} onClick={() => remove.mutate(m.id)} />}
          </div>
        ))}
      </div>
      {adding && <AddMember onClose={() => setAdding(false)} />}
    </section>
  );
}

function Agents() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ['agent-tokens'], queryFn: () => get('/api/agent-tokens') });
  const [name, setName] = useState('');
  const [canSpend, setCanSpend] = useState(false);
  const [created, setCreated] = useState<{ token: string; name: string; mcpUrl: string } | null>(null);
  const qc = useQueryClient(); const onError = useErrorToast(); const toast = useToast();
  const create = useMutation({ mutationFn: () => post('/api/agent-tokens', { name: name.trim(), canSpend }), onSuccess: (d: any) => { setCreated(d); setName(''); setCanSpend(false); qc.invalidateQueries({ queryKey: ['agent-tokens'] }); }, onError });
  const revoke = useMutation({ mutationFn: (id: string) => del(`/api/agent-tokens/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['agent-tokens'] }); toast({ text: 'Token revoked. Agents using it are signed out at once.' }); }, onError });
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast({ text: 'Copied' }), () => undefined);
  if (q.isLoading) return <PageLoading />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const mcpUrl: string = q.data.mcpUrl;
  const canGrantSpend = me.user?.role !== 'member';
  const config = (token: string) => JSON.stringify({ mcpServers: { commerceforge: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  return (
    <div className="stack">
      <section className="card">
        <div className="card-head"><h3>Let an AI agent run CommerceForge</h3></div>
        <div className="card-body stack">
          <p>Everything you can do in the app, an agent can do over MCP: research ads, pick a supplier, build the store, write and render videos, prepare campaigns. Connect Claude, Cursor or any MCP client to this address with a token below.</p>
          <div className="row"><code className="code grow">{mcpUrl}</code><Button size="sm" variant="text" icon={<Copy size={16} />} aria-label="Copy the MCP address" onClick={() => copy(mcpUrl)} /></div>
          <Notice tone="info">An agent acts as you, with your role, in this workspace. Spending money stays off unless you allow it on the token: without that, an agent can prepare and validate a campaign, and you authorize it here.</Notice>
        </div>
      </section>
      <section className="card">
        <div className="card-head"><h3>New agent token</h3></div>
        <div className="card-body stack">
          <TextField label="Name" placeholder="Claude on my laptop" value={name} maxLength={80} onChange={e => setName(e.target.value)} hint="So you know which agent is which when you revoke one." />
          <label className="row" htmlFor="tok-spend">
            <Switch id="tok-spend" checked={canSpend} onChange={setCanSpend} label="Allow authorizing ad spend and publishing" />
            <span className="grow">Allow authorizing ad spend and publishing{!canGrantSpend && <span className="small muted"> (owners and admins only)</span>}</span>
          </label>
          {canSpend && <Notice tone="warning" title="This agent can spend money">It can authorize an exact maximum spend, publish campaigns to Meta and TikTok, resume them and raise budgets, up to what it authorizes. Give this only to an agent you trust with your ad accounts.</Notice>}
          <div><Button variant="filled" icon={<Bot size={16} />} disabled={!name.trim() || (canSpend && !canGrantSpend)} loading={create.isPending} onClick={() => create.mutate()}>Create token</Button></div>
        </div>
      </section>
      <section className="card">
        <div className="card-head"><h3>Your agent tokens</h3></div>
        {q.data.tokens.length === 0 ? <div className="card-body"><p className="muted">No tokens yet.</p></div> : (
          <div className="list">
            {q.data.tokens.map((t: any) => (
              <div key={t.id} className="list-item">
                <div className="avatar" aria-hidden><Bot size={18} /></div>
                <div className="grow">
                  <div className="row"><b>{t.name}</b>{t.canSpend ? <Badge tone="warning">Can spend</Badge> : <Badge tone="outline">No spending</Badge>}</div>
                  <div className="small muted"><span className="mono">{t.prefix}…</span> · created {ago(t.createdAt)} · {t.lastUsedAt ? `last used ${ago(t.lastUsedAt)}` : 'never used'}</div>
                </div>
                <Button size="sm" variant="text" aria-label={`Revoke ${t.name}`} icon={<Trash2 size={16} />} loading={revoke.isPending && revoke.variables === t.id} onClick={() => revoke.mutate(t.id)} />
              </div>
            ))}
          </div>
        )}
      </section>
      {created && (
        <Dialog title={`Token for ${created.name}`} onClose={() => setCreated(null)} actions={<Button variant="filled" onClick={() => setCreated(null)}>Done</Button>}>
          <div className="stack">
            <Notice tone="warning">Copy it now. It is shown once and stored only as a hash.</Notice>
            <div className="row"><code className="code grow" style={{ wordBreak: 'break-all' }}>{created.token}</code><Button size="sm" variant="tonal" icon={<Copy size={16} />} onClick={() => copy(created.token)}>Copy</Button></div>
            <div className="small muted">Claude Code: <span className="mono">claude mcp add --transport http commerceforge {created.mcpUrl} --header "Authorization: Bearer …"</span></div>
            <div className="small muted">Other MCP clients (JSON config):</div>
            <pre className="code" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 }}>{config(created.token)}</pre>
            <div><Button size="sm" variant="text" icon={<Copy size={16} />} onClick={() => copy(config(created.token))}>Copy config</Button></div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function AddMember({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: '', email: '', role: 'member', tempPassword: '' });
  const qc = useQueryClient(); const onError = useErrorToast(); const toast = useToast();
  const m = useMutation({ mutationFn: () => post('/api/members', f), onSuccess: () => { qc.invalidateQueries({ queryKey: ['members'] }); toast({ text: 'Member added. Share the temporary password with them directly.' }); onClose(); }, onError });
  return (
    <Dialog title="Add a member" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" disabled={!f.name || !f.email || f.tempPassword.length < 10} loading={m.isPending} onClick={() => m.mutate()}>Add</Button></>}>
      <div className="stack">
        <TextField label="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <TextField label="Email" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <div className="field"><label htmlFor="am-role">Role</label><select id="am-role" className="select" value={f.role} onChange={e => setF({ ...f, role: e.target.value })}><option value="member">Member — works in projects</option><option value="admin">Admin — also manages connections and spend</option></select></div>
        <TextField label="Temporary password" type="password" autoComplete="new-password" value={f.tempPassword} onChange={e => setF({ ...f, tempPassword: e.target.value })} hint="At least 10 characters. No email is sent; share it yourself." />
      </div>
    </Dialog>
  );
}

const ACTION_LABEL = (a: string) => a.replace(/[._]/g, ' ');

function Data() {
  const q = useQuery({ queryKey: ['activity'], queryFn: () => get('/api/activity') });
  return (
    <div className="stack lg">
      <section className="card"><div className="card-head"><h3>Export</h3></div><div className="card-body stack">
        <span className="small muted">All projects with their stages, versions and history as JSON. Credentials are never included.</span>
        <div><a className="btn outlined" href="/api/settings/export"><Download size={16} />Download export</a></div>
      </div></section>
      <section className="card"><div className="card-head"><h3>Recent activity</h3></div>
        <div className="list" style={{ maxHeight: 520, overflow: 'auto' }}>
          {q.data?.items.map((a: any) => <div key={a.id} className="list-item small"><div className="grow"><b style={{ textTransform: 'capitalize' }}>{ACTION_LABEL(a.action)}</b>{a.pname && <span className="muted"> · {a.pname}</span>}</div><span className="muted">{a.uname ?? 'System'} · {ago(a.at)}</span></div>)}
          {q.data?.items.length === 0 && <div className="list-item small muted">Nothing yet.</div>}
        </div>
      </section>
    </div>
  );
}

function Affiliates() {
  const q = useQuery({ queryKey: ['admin-affiliates'], queryFn: () => get('/api/admin/affiliates') });
  const [programs, setPrograms] = useState<any[] | null>(null);
  const qc = useQueryClient(); const toast = useToast(); const onError = useErrorToast();
  const list = programs ?? q.data?.programs ?? [];
  const m = useMutation({ mutationFn: () => put('/api/admin/affiliates', list), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-affiliates'] }); setPrograms(null); toast({ text: 'Saved' }); }, onError });
  const set = (i: number, k: string, v: any) => setPrograms(list.map((p: any, j: number) => j === i ? { ...p, [k]: v } : p));
  if (q.isLoading) return <PageLoading />;
  return (
    <div className="stack lg">
      <Notice tone="info" title="Your own referral links only.">CommerceForge ships with every program off and no IDs. Join a program yourself, then paste the link or ID it gives you. Each link appears only in the places listed, always with its disclosure.</Notice>
      {list.map((p: any, i: number) => (
        <section key={p.id} className="card"><div className="card-head"><h3>{p.name}</h3><Switch checked={p.enabled} onChange={v => set(i, 'enabled', v)} label={`Enable ${p.name}`} /></div>
          <div className="card-body stack">
            {p.hosts ? (
              <>
                <span className="small muted">Adds tracking parameters to supplier links on {p.hosts.join(', ')}. Existing parameters are never overwritten.</span>
                {Object.entries(p.params ?? {}).map(([k, v]) => <TextField key={k} label={`Parameter “${k}”`} value={v as string} onChange={e => set(i, 'params', { ...p.params, [k]: e.target.value })} />)}
              </>
            ) : <TextField label="Referral URL" placeholder="https://…" value={p.referralUrl ?? ''} onChange={e => set(i, 'referralUrl', e.target.value)} />}
            <TextField label="Disclosure shown next to the link" value={p.disclosure} onChange={e => set(i, 'disclosure', e.target.value)} />
            <span className="small muted">Shown in: {p.contexts.join(', ').replace(/_/g, ' ')}</span>
          </div>
        </section>
      ))}
      <div><Button variant="filled" loading={m.isPending} disabled={!programs} onClick={() => m.mutate()}>Save programs</Button></div>
      {q.data?.clicks.length > 0 && <section className="card"><div className="card-head"><h3>Referral clicks</h3></div><div className="card-body"><table className="table"><thead><tr><th>Program</th><th>Where</th><th className="num">Clicks</th></tr></thead><tbody>{q.data.clicks.map((c: any) => <tr key={c.program + c.context}><td>{c.program}</td><td>{c.context}</td><td className="num">{c.n}</td></tr>)}</tbody></table><p className="small muted">Clicks only. Commissions are reported by each program, not here.</p></div></section>}
    </div>
  );
}

function Instance() {
  const q = useQuery({ queryKey: ['admin-instance'], queryFn: () => get('/api/admin/instance') });
  if (q.isLoading) return <PageLoading />;
  const d = q.data;
  return (
    <div className="stack lg">
      <section className="card"><div className="card-head"><h3>This server</h3></div><div className="card-body">
        <dl className="kv">
          <dt>Edition</dt><dd>{d.mode === 'hosted' ? 'Hosted' : 'Self-hosted'}</dd>
          <dt>Public URL</dt><dd>{d.publicUrl}</dd>
          <dt>Sign-up</dt><dd>{d.allowSignup ? 'Open' : 'Closed'}</dd>
          <dt>Billing</dt><dd>{d.stripeConfigured ? 'Stripe configured' : 'Not configured'}</dd>
          <dt>Shopify OAuth app</dt><dd>{d.shopifyOAuth ? 'Configured' : 'Not configured (access tokens only)'}</dd>
          <dt>Totals</dt><dd>{d.counts.users} users · {d.counts.orgs} workspaces · {d.counts.projects} projects</dd>
        </dl>
      </div></section>
      <section className="card"><div className="card-head"><h3><ShieldAlert size={16} style={{ verticalAlign: '-3px' }} /> Security log</h3></div>
        <div className="list" style={{ maxHeight: 420, overflow: 'auto' }}>{d.audit.map((a: any, i: number) => <div key={i} className="list-item small"><span className="grow" style={{ textTransform: 'capitalize' }}>{ACTION_LABEL(a.action)}</span><span className="muted">{ago(a.at)}</span></div>)}</div>
      </section>
    </div>
  );
}

function Account() {
  const toast = useToast();
  const onError = useErrorToast();
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [del, setDel] = useState({ open: false, password: '', confirm: '' });
  const change = useMutation({ mutationFn: () => post('/api/auth/password', { current: pw.current, next: pw.next }), onSuccess: () => { setPw({ current: '', next: '', again: '' }); toast({ text: 'Password changed. Other sessions were signed out.' }); }, onError });
  const remove = useMutation({ mutationFn: () => post('/api/account/delete', { password: del.password, confirm: del.confirm }), onSuccess: () => { window.location.href = '/'; }, onError });
  const mismatch = pw.again.length > 0 && pw.next !== pw.again;
  return (
    <div className="stack lg">
      <section className="card"><div className="card-head"><h3>Change password</h3></div>
        <form className="card-body stack" onSubmit={e => { e.preventDefault(); change.mutate(); }}>
          <TextField label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} />
          <TextField label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} />
          <TextField label="New password again" type="password" autoComplete="new-password" error={mismatch ? 'The two new passwords differ.' : null} value={pw.again} onChange={e => setPw({ ...pw, again: e.target.value })} />
          <div><Button type="submit" variant="filled" loading={change.isPending} disabled={!pw.current || pw.next.length < 10 || pw.next !== pw.again}>Change password</Button></div>
        </form>
      </section>
      <section className="card"><div className="card-head"><h3>Delete account</h3></div>
        <div className="card-body stack">
          <p className="small muted" style={{ margin: 0 }}>Deletes your account. Workspaces where you are the only member are deleted with their projects, files and stored credentials. Download an export under Data and activity first if you want a copy. This cannot be undone.</p>
          <div><Button variant="outlined" icon={<Trash2 size={16} />} onClick={() => setDel({ ...del, open: true })}>Delete my account</Button></div>
        </div>
      </section>
      {del.open && (
        <Dialog title="Delete your account?" onClose={() => setDel({ open: false, password: '', confirm: '' })}
          actions={<><Button variant="text" onClick={() => setDel({ open: false, password: '', confirm: '' })}>Cancel</Button><Button variant="filled" loading={remove.isPending} disabled={!del.password || del.confirm !== 'DELETE'} onClick={() => remove.mutate()}>Delete permanently</Button></>}>
          <div className="stack">
            <p className="small" style={{ margin: 0 }}>This cannot be undone. Campaigns already on an ad platform are not touched there; the deletion is refused while any may still be running.</p>
            <TextField label="Your password" type="password" autoComplete="current-password" value={del.password} onChange={e => setDel({ ...del, password: e.target.value })} />
            <TextField label="Type DELETE to confirm" value={del.confirm} onChange={e => setDel({ ...del, confirm: e.target.value })} />
          </div>
        </Dialog>
      )}
    </div>
  );
}
