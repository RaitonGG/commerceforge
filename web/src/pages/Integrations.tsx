import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, ExternalLink, CheckCircle2, ChevronRight } from 'lucide-react';
import { get, put, post, del } from '../lib/api';
import { PageHead } from '../components/Shell';
import { Button, Badge, Status, PageLoading, ErrorState, Drawer, TextField, Notice, useErrorToast, useToast } from '../components/ui';
import { ago } from '../lib/format';
import { useSession } from '../lib/session';

const CATEGORY: Record<string, string> = { ads: 'Ad research', suppliers: 'Suppliers', store: 'Store', campaigns: 'Ad accounts', ai: 'AI models', media: 'Media', billing: 'Billing' };
const STATUS_INFO: Record<string, { label: string; tone: any }> = { implemented: { label: 'Available', tone: 'success' }, implemented_unverified: { label: 'Unverified', tone: 'warning' }, sample: { label: 'Sample', tone: 'sample' }, planned: { label: 'Planned', tone: 'outline' } };

export default function Integrations() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => get('/api/integrations') });
  const [open, setOpen] = useState<any>(null);
  // Back from TikTok's approval page at /integrations/tiktok?auth_code=…&state=…
  const loc = useLocation(); const nav = useNavigate(); const toast = useToast(); const onError = useErrorToast(); const qc = useQueryClient();
  const handled = useRef(false);
  const tiktok = useMutation({ mutationFn: (address: string) => post('/api/integrations/tiktok_ads/oauth/exchange', { address }), onSuccess: (r: any) => { qc.invalidateQueries(); toast({ text: r.message }); }, onError });
  useEffect(() => {
    if (handled.current || loc.pathname !== '/integrations/tiktok') return;
    handled.current = true;
    const address = window.location.href;
    nav('/integrations', { replace: true });
    if (/[?&](auth_code|code)=/.test(address)) tiktok.mutate(address);
  }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isLoading) return <PageLoading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const groups = Object.entries(CATEGORY).map(([k, label]) => ({ k, label, items: q.data.connections.filter((c: any) => c.info.category === k && (k !== 'billing' || me.mode === 'hosted')) })).filter(g => g.items.length);
  return (
    <>
      <PageHead title="Integrations" sub="Connect the providers you use. Credentials are encrypted at rest and never sent to the browser. “Unverified” means the adapter follows the provider's documentation but has not been tested against a live account." />
      <div className="stack lg">
        {groups.map(g => (
          <section key={g.k}>
            <h2 className="section-title">{g.label}</h2>
            <div className="grid auto">
              {g.items.map((c: any) => (
                <button key={c.info.id} onClick={() => setOpen(c)} className="card hover-card" style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', padding: 18, border: '1px solid var(--outline-variant)', borderRadius: 16, background: 'var(--surface-c-lowest)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="row between"><b>{c.info.name}</b><Status value={c.status} /></div>
                  <span className="small muted">{c.info.summary}</span>
                  <div className="row wrap" style={{ gap: 6 }}><Badge tone={STATUS_INFO[c.info.status]?.tone}>{STATUS_INFO[c.info.status]?.label}</Badge>{c.lastError && c.status !== 'waiting_on_provider' && <Badge tone="error">Last test failed</Badge>}<span className="grow" /><span className="row" style={{ gap: 4, color: 'var(--primary)', font: 'var(--t-label-l)' }}>{c.info.status === 'planned' || c.info.credentials.length === 0 ? 'Details' : c.status === 'connected' ? 'Manage' : 'Connect'}<ChevronRight size={16} aria-hidden /></span></div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {open && <ProviderDrawer c={q.data.connections.find((x: any) => x.info.id === open.info.id) ?? open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ProviderDrawer({ c, onClose }: { c: any; onClose: () => void }) {
  const { me } = useSession();
  const [values, setValues] = useState<Record<string, string>>(c.fields);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const canEdit = me.user?.role !== 'member';
  const refresh = () => qc.invalidateQueries({ queryKey: ['integrations'] });
  const save = useMutation({ mutationFn: () => put(`/api/integrations/${c.info.id}`, values), onSuccess: (r: any) => { refresh(); toast({ text: r.status === 'incomplete' ? `Saved. Still missing: ${r.missing.join(', ')}` : 'Saved' }); }, onError });
  const test = useMutation({ mutationFn: () => post(`/api/integrations/${c.info.id}/test`), onSuccess: (r: any) => { setResult(r); refresh(); }, onError: (e: any) => { setResult({ ok: false, message: e.message }); refresh(); } });
  const remove = useMutation({ mutationFn: () => del(`/api/integrations/${c.info.id}`), onSuccess: () => { refresh(); onClose(); }, onError });
  const info = c.info;
  return (
    <Drawer title={info.name} onClose={onClose}>
      <div className="stack lg">
        <div className="row wrap"><Status value={c.status} /><Badge tone={STATUS_INFO[info.status]?.tone}>{STATUS_INFO[info.status]?.label}</Badge>{c.lastOkAt && <span className="small muted">Last OK {ago(c.lastOkAt)}</span>}</div>
        <p style={{ margin: 0 }}>{info.summary}</p>
        {info.status === 'implemented_unverified' && <Notice tone="warning" title="Unverified adapter.">Built from the provider’s documentation; not yet tested against a live account. Use the connection test and report problems.</Notice>}
        {info.status === 'planned' && <Notice tone="neutral">Not available in this release.</Notice>}
        {info.credentials.length > 0 && info.status !== 'planned' && (
          <section className="stack">
            <h3 className="section-title" style={{ margin: 0 }}>Credentials</h3>
            {info.getKeys && (
              <div className="get-keys">
                {Array.isArray(info.getKeys.steps) ? (
                  <>
                    <p className="small" style={{ margin: 0 }}><b>How to connect</b></p>
                    <ol className="steps small">
                      {info.getKeys.steps.map((st: { text: string; url?: string; linkLabel?: string }, i: number) => (
                        <li key={i}>{st.text}{st.url && <> <a href={st.url} target="_blank" rel="noreferrer noopener" className="ext-link">{st.linkLabel ?? 'Open'} <ExternalLink size={12} aria-hidden /></a></>}</li>
                      ))}
                    </ol>
                  </>
                ) : (
                  <>
                    <a href={info.getKeys.url} target="_blank" rel="noreferrer noopener" className="btn tonal get-keys-link">Get your {info.credentials.length > 1 ? 'keys' : 'key'} from {info.name.split(' (')[0]} <ExternalLink size={14} aria-hidden /></a>
                    <p className="small muted" style={{ margin: 0 }}>{info.getKeys.steps}</p>
                  </>
                )}
              </div>
            )}
            {info.id === 'openrouter' && canEdit && <OpenRouterSignIn />}
            {info.id === 'tiktok_ads' && canEdit && <TikTokConnect values={values} />}
            {info.credentials.map((f: any) => <TextField key={f.key} label={<>{f.label}{f.optional && <span className="muted"> (optional)</span>}</>} type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={f.placeholder} hint={f.help} value={values[f.key] ?? ''} disabled={!canEdit} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />)}
            {!canEdit && <Notice tone="neutral">Only owners and admins can change credentials.</Notice>}
            <div className="row wrap">
              {canEdit && <Button variant="filled" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}
              {c.status !== 'not_connected' && <Button variant="outlined" loading={test.isPending} onClick={() => test.mutate()}>Test connection</Button>}
              {canEdit && c.status !== 'not_connected' && <Button variant="danger-text" onClick={() => remove.mutate()}>Disconnect</Button>}
            </div>
            {result && <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice>}
            {c.lastError && !result && <Notice tone="error" title="Last error:">{c.lastError}</Notice>}
          </section>
        )}
        {info.id === 'shopify' && <Notice tone="info">You can also connect Shopify with OAuth from a project’s Build stage when the operator has configured a Shopify app.</Notice>}
        <section className="stack sm"><h3 className="section-title" style={{ margin: 0 }}>Can do</h3><ul className="checklist small">{info.capabilities.map((x: string) => <li key={x}><CheckCircle2 size={16} className="qa-ok" />{x}</li>)}</ul></section>
        {info.unsupported.length > 0 && <section className="stack sm"><h3 className="section-title" style={{ margin: 0 }}>Cannot do</h3><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{info.unsupported.map((x: string) => <li key={x}>{x}</li>)}</ul></section>}
        {info.approvals.length > 0 && <section className="stack sm"><h3 className="section-title" style={{ margin: 0 }}>You need</h3><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{info.approvals.map((x: string) => <li key={x}>{x}</li>)}</ul></section>}
        {info.limitations.length > 0 && <section className="stack sm"><h3 className="section-title" style={{ margin: 0 }}>Limits</h3><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{info.limitations.map((x: string) => <li key={x}>{x}</li>)}</ul></section>}
        <dl className="kv small"><dt>Costs</dt><dd>{info.costs}</dd>{info.docsUrl?.startsWith('http') && <><dt>Docs</dt><dd><a href={info.docsUrl} target="_blank" rel="noreferrer noopener" className="row">Provider documentation <ExternalLink size={12} /></a></dd></>}</dl>
      </div>
    </Drawer>
  );
}

/** TikTok's advertiser approval: saves the app keys, opens TikTok, and the token comes back by itself. */
function TikTokConnect({ values }: { values: Record<string, string> }) {
  const qc = useQueryClient(); const toast = useToast(); const onError = useErrorToast();
  const info = useQuery({ queryKey: ['tiktok-oauth-info'], queryFn: () => get('/api/integrations/tiktok_ads/oauth/info') });
  const [address, setAddress] = useState('');
  const start = useMutation({
    mutationFn: async () => { await put('/api/integrations/tiktok_ads', { appId: values.appId ?? '', appSecret: values.appSecret ?? '' }); return post('/api/integrations/tiktok_ads/oauth/start'); },
    onSuccess: (r: any) => { window.location.href = r.url; }, onError,
  });
  const paste = useMutation({ mutationFn: () => post('/api/integrations/tiktok_ads/oauth/exchange', { address }), onSuccess: (r: any) => { setAddress(''); qc.invalidateQueries(); toast({ text: r.message }); }, onError });
  const ready = !!values.appId && !!values.appSecret;
  return (
    <div className="stack sm">
      {info.data?.redirectUri && <p className="small" style={{ margin: 0 }}>Redirect URL to add in your TikTok app: <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{info.data.redirectUri}</code></p>}
      <div className="row wrap">
        <Button variant="filled" disabled={!ready} loading={start.isPending} onClick={() => start.mutate()}>Connect with TikTok</Button>
        {!ready && <span className="small muted">Enter the App ID and Secret first.</span>}
      </div>
      <details className="small">
        <summary>Approved, but the page after TikTok did not load?</summary>
        <div className="stack sm" style={{ marginTop: 8 }}>
          <TextField label="Address from the browser bar" placeholder="…?auth_code=…&state=…" value={address} onChange={e => setAddress(e.target.value)} />
          <div><Button variant="outlined" disabled={!address.trim()} loading={paste.isPending} onClick={() => paste.mutate()}>Finish connecting</Button></div>
        </div>
      </details>
    </div>
  );
}

/** OpenRouter's own sign-in (PKCE): approve on openrouter.ai and the key comes back by itself. */
function OpenRouterSignIn() {
  const onError = useErrorToast();
  const start = useMutation({ mutationFn: () => post('/api/integrations/openrouter/oauth/start'), onSuccess: (r: any) => { window.location.href = r.url; }, onError });
  return (
    <div className="row wrap">
      <Button variant="filled" loading={start.isPending} onClick={() => start.mutate()}>Sign in with OpenRouter</Button>
      <span className="small muted">Or paste a key below.</span>
    </div>
  );
}
