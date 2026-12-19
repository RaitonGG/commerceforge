import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, Smartphone, Wand2, CheckCircle2, Download, Upload, RotateCcw, ArrowRight, Pencil, ExternalLink, Store } from 'lucide-react';
import { get, post, put, waitJob } from '../../lib/api';
import { Button, Badge, Notice, Empty, Segmented, JobProgress, Skeleton, Dialog, TextField, useErrorToast, useToast, Status } from '../../components/ui';
import { StorePreview } from '../../components/StorePreview';
import { StageIntro } from './ProjectPage';
import { ago } from '../../lib/format';

export default function BuildStage({ project: p }: { project: any }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const onError = useErrorToast();
  const q = useQuery({ queryKey: ['build', p.id], queryFn: () => get(`/api/projects/${p.id}/build`), enabled: !!p.product });
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [page, setPage] = useState('home');
  const [job, setJob] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [pushing, setPushing] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['build', p.id] }); qc.invalidateQueries({ queryKey: ['project', p.id] }); };
  const generate = useMutation({
    mutationFn: async (style?: string) => { const { jobId } = await post(`/api/projects/${p.id}/build/generate`, { style }); return waitJob(jobId, setJob); },
    onSuccess: j => { setJob(null); refresh(); if (j.status === 'failed') onError(new Error(j.error ?? 'Generation failed')); }, onError,
  });
  const section = useMutation({ mutationFn: (s: string) => post(`/api/projects/${p.id}/build/regenerate-section`, { section: s }), onSuccess: () => { refresh(); toast({ text: 'New version saved' }); }, onError });
  const approve = useMutation({ mutationFn: (version: number | null) => post(`/api/projects/${p.id}/build/approve`, { version }), onSuccess: refresh, onError });
  const restore = useMutation({ mutationFn: (version: number) => post(`/api/projects/${p.id}/build/restore`, { version }), onSuccess: () => { refresh(); toast({ text: 'Restored as a new version' }); }, onError });
  const d = q.data;
  const stage = p.stages.find((s: any) => s.id === 'build');
  // The sample walks itself forward: an empty Build starts its draft on first visit.
  const autoRan = useRef(false);
  const sourceOk = ['completed', 'review'].includes(p.stages.find((s: any) => s.id === 'source')?.status);
  useEffect(() => { if (p.isSample && d && !d.content && sourceOk && !autoRan.current) { autoRan.current = true; generate.mutate(undefined); } }, [d, p.isSample, sourceOk]);
  if (!p.product) return <div className="card"><Empty title="Choose a product first" action={<Button variant="filled" onClick={() => nav(`/projects/${p.id}/discover`)}>Go to Discover</Button>}>The store draft is written from the product you pick in Discover.</Empty></div>;
  if (q.isLoading) return <Skeleton h={480} r={16} />;
  const hasSupplier = p.stages.find((s: any) => s.id === 'source')?.status === 'completed' || p.stages.find((s: any) => s.id === 'source')?.status === 'review';
  if (!d.content) return (
    <div>
      <StageIntro title="Build" text="A complete store draft written from the product, supplier and price: brand, product page, FAQ and policy drafts." />
      <div className="card">
        {generate.isPending ? <div className="card-body stack" style={{ padding: 40 }}><JobProgress job={job ?? { status: 'running', progress: 'Starting', error: null }} /></div> :
          <Empty icon={<Store size={28} />} title="No store draft yet" action={<Button variant="filled" icon={<Wand2 size={18} />} disabled={!hasSupplier} onClick={() => generate.mutate(undefined)}>Generate store draft</Button>}>
            {hasSupplier ? 'Uses the product, supplier facts and your price. Policy pages are drafts with placeholders for you to complete.' : 'Choose a primary supplier and set a price in Source first.'}
          </Empty>}
      </div>
    </div>
  );
  const c = d.content;
  const isApproved = d.approvedVersion === d.currentVersion;
  return (
    <div>
      <StageIntro title="Build" text="Review the draft, edit any part, then approve the version you want. Approved versions are never overwritten." stale={stage.stale}
        actions={<>
          <Button variant="outlined" icon={<Download size={18} />} onClick={() => { window.location.href = `/api/projects/${p.id}/build/export.csv`; }}>Shopify CSV</Button>
          {isApproved ? <Button variant="filled" icon={<ArrowRight size={18} />} onClick={() => nav(`/projects/${p.id}/create`)}>Continue to Create</Button> :
            <Button variant="filled" icon={<CheckCircle2 size={18} />} loading={approve.isPending} onClick={() => approve.mutate(d.currentVersion)}>Approve version {d.currentVersion}</Button>}
        </>} />
      <div className="split">
        <div className="stack">
          <div className="row wrap between">
            <Segmented label="Preview device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: 'Desktop', icon: <Monitor size={16} /> }, { value: 'mobile', label: 'Mobile', icon: <Smartphone size={16} /> }]} />
            <select className="select sm" style={{ width: 'auto' }} aria-label="Page" value={page} onChange={e => setPage(e.target.value)}>
              <option value="home">Product page</option><option value="about">About</option><option value="contact">Contact</option><option value="shipping">Shipping policy</option><option value="returns">Returns policy</option><option value="privacy">Privacy policy</option><option value="terms">Terms</option>
            </select>
          </div>
          {generate.isPending && <JobProgress job={job ?? { status: 'running', progress: 'Starting', error: null }} />}
          <div className={`device ${device}`} style={{ width: device === 'mobile' ? 390 : '100%', maxWidth: '100%' }}>
            {device === 'desktop' && <div className="browser-bar"><i /><i /><i /><span className="addr">{c.seo.handle ? `${c.brand.domainIdeas?.[0] ?? 'your-store.com'}/products/${c.seo.handle}` : 'preview'}</span></div>}
            <div style={{ maxHeight: device === 'mobile' ? 760 : 820, overflow: 'auto' }}><StorePreview c={c} device={device} page={page} /></div>
          </div>
        </div>
        <aside className="stack">
          <section className="card">
            <div className="card-head"><h3>Version {d.currentVersion}</h3>{isApproved ? <Badge tone="success">Approved</Badge> : d.approvedVersion ? <Badge>v{d.approvedVersion} approved</Badge> : <Badge tone="outline">Draft</Badge>}</div>
            <div className="card-body stack">
              <div className="row wrap" style={{ gap: 8 }}>
                <Button size="sm" variant="tonal" icon={<Pencil size={14} />} onClick={() => setEditing(true)}>Edit copy</Button>
                <select className="select sm" style={{ width: 'auto' }} aria-label="Regenerate a section" value="" onChange={e => e.target.value && section.mutate(e.target.value)}>
                  <option value="">Regenerate a section…</option><option value="brand">Brand name and tagline</option><option value="home">Headline</option><option value="product">Product copy</option><option value="howItWorks">How it works</option><option value="faq">FAQ</option><option value="seo">SEO</option>
                </select>
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <span className="small muted">Style</span>
                {(['clean', 'bold', 'soft'] as const).map(s => <button key={s} className="chip" style={{ height: 28 }} aria-pressed={c.style === s} onClick={() => c.style !== s && generate.mutate(s)}>{s}</button>)}
              </div>
              {d.flags.length > 0 && <Notice tone="warning" title="Wording to check:">{d.flags.map((f: any) => `“${f.match}” — ${f.advice}`).join(' ')}</Notice>}
              {c.notices.map((n: string, i: number) => <Notice key={i} tone="neutral">{n}</Notice>)}
            </div>
          </section>
          <section className="card">
            <div className="card-head"><h3>Brand</h3></div>
            <div className="card-body stack sm">
              <b style={{ font: 'var(--t-title-m)' }}>{c.brand.name}</b>
              <span className="muted small">{c.brand.positioning}</span>
              <div className="row" style={{ gap: 6 }}>{Object.entries(c.brand.palette).map(([k, v]) => <span key={k} title={`${k}: ${v}`} style={{ width: 28, height: 28, borderRadius: 8, background: v as string, border: '1px solid var(--outline-variant)' }} />)}</div>
              <span className="small muted">Alternatives: {c.brand.nameOptions.slice(0, 4).join(' · ')}</span>
              <span className="small muted">Generated names are not checked against trademarks or domain registrations. Search both before you use one.</span>
            </div>
          </section>
          <section className="card">
            <div className="card-head"><h3>Publish to Shopify</h3>{d.published && <Status value="draft" />}</div>
            <div className="card-body stack">
              {d.isSample ? <Notice tone="warning">Sample projects can’t be pushed to a real store. Export the CSV to see the format.</Notice> :
                d.published ? <div className="stack sm"><span className="small">Pushed version {d.published.version} as a <b>draft</b> product {ago(d.published.at)}.</span><a href={d.published.url} target="_blank" rel="noreferrer noopener" className="row small">Open in Shopify <ExternalLink size={12} /></a></div> :
                  <span className="small muted">Creates a draft product and unpublished pages in your store. Nothing becomes visible to shoppers until you publish it in Shopify.</span>}
              {!d.isSample && (d.shopifyConnected
                ? <Button variant="outlined" icon={<Upload size={16} />} disabled={!d.approvedVersion} onClick={() => setPushing(true)}>{d.approvedVersion ? `Push version ${d.approvedVersion} as draft` : 'Approve a version first'}</Button>
                : <Button variant="outlined" onClick={() => nav('/integrations')}>Connect Shopify</Button>)}
              {d.shopifyReferral && !d.shopifyConnected && <span className="small muted">No store yet? <a href={d.shopifyReferral.url} target="_blank" rel="noreferrer noopener sponsored" onClick={() => post('/api/affiliate/click', { program: 'shopify', context: 'shopify_onboarding' }).catch(() => {})}>Start a Shopify trial</a>. {d.shopifyReferral.disclosure}</span>}
            </div>
          </section>
          <section className="card">
            <div className="card-head"><h3>Versions</h3></div>
            <div className="list" style={{ maxHeight: 280, overflow: 'auto' }}>
              {d.versions.map((v: any) => (
                <div key={v.version} className="list-item" style={{ minHeight: 48 }}>
                  <div className="grow"><div className="row"><b>v{v.version}</b>{v.version === d.approvedVersion && <Badge tone="success">Approved</Badge>}<span className="small muted">{v.generator === 'template' ? 'Template (no AI)' : v.generator === 'manual' ? 'Edited' : v.generator}</span></div><div className="small muted ellipsis">{v.note} · {ago(v.created_at)}</div></div>
                  {v.version !== d.currentVersion && <Button size="sm" variant="text" icon={<RotateCcw size={14} />} onClick={() => restore.mutate(v.version)}>Restore</Button>}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
      {editing && <EditStore p={p} c={c} onClose={() => setEditing(false)} onSaved={refresh} />}
      {pushing && <PushDialog p={p} d={d} onClose={() => setPushing(false)} onDone={refresh} />}
    </div>
  );
}

function EditStore({ p, c, onClose, onSaved }: { p: any; c: any; onClose: () => void; onSaved: () => void }) {
  const [x, setX] = useState(() => structuredClone(c));
  const onError = useErrorToast();
  const save = useMutation({ mutationFn: () => put(`/api/projects/${p.id}/build/content`, { content: x, note: 'Edited copy' }), onSuccess: () => { onSaved(); onClose(); }, onError });
  const set = (path: string[], v: string) => setX((o: any) => { const n = structuredClone(o); let t = n; for (const k of path.slice(0, -1)) t = t[k]; t[path[path.length - 1]] = v; return n; });
  return (
    <Dialog title="Edit store copy" wide onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" loading={save.isPending} onClick={() => save.mutate()}>Save as new version</Button></>}>
      <div className="stack">
        <div className="grid c2"><TextField label="Brand name" value={x.brand.name} maxLength={60} onChange={e => set(['brand', 'name'], e.target.value)} /><TextField label="Tagline" value={x.brand.tagline} maxLength={140} onChange={e => set(['brand', 'tagline'], e.target.value)} /></div>
        <TextField label="Headline" value={x.home.headline} maxLength={120} onChange={e => set(['home', 'headline'], e.target.value)} />
        <TextField label="Subheadline" value={x.home.subhead} maxLength={240} onChange={e => set(['home', 'subhead'], e.target.value)} />
        <div className="grid c2"><TextField label="Product title" value={x.product.title} maxLength={120} onChange={e => set(['product', 'title'], e.target.value)} /><TextField label="Button text" value={x.home.cta} maxLength={40} onChange={e => set(['home', 'cta'], e.target.value)} /></div>
        <div className="field"><label htmlFor="es-desc">Description</label><textarea id="es-desc" className="textarea" rows={6} maxLength={2000} value={x.product.description} onChange={e => set(['product', 'description'], e.target.value)} /></div>
        {x.product.benefits.map((b: any, i: number) => <div key={i} className="grid c2"><TextField label={`Benefit ${i + 1}`} value={b.title} maxLength={80} onChange={e => set(['product', 'benefits', String(i), 'title'], e.target.value)} /><TextField label="Detail" value={b.body} maxLength={300} onChange={e => set(['product', 'benefits', String(i), 'body'], e.target.value)} /></div>)}
        <div className="field"><label htmlFor="es-ship">Shipping policy (draft)</label><textarea id="es-ship" className="textarea" rows={4} value={x.pages.shipping} onChange={e => set(['pages', 'shipping'], e.target.value)} /></div>
        <div className="field"><label htmlFor="es-ret">Returns policy (draft)</label><textarea id="es-ret" className="textarea" rows={4} value={x.pages.returns} onChange={e => set(['pages', 'returns'], e.target.value)} /></div>
      </div>
    </Dialog>
  );
}

function PushDialog({ p, d, onClose, onDone }: { p: any; d: any; onClose: () => void; onDone: () => void }) {
  const [shop, setShop] = useState('');
  const [job, setJob] = useState<any>(null);
  const onError = useErrorToast();
  const m = useMutation({ mutationFn: async () => { const { jobId } = await post(`/api/projects/${p.id}/build/publish`, { confirmShop: shop.trim(), version: d.approvedVersion }); return waitJob(jobId, setJob); }, onSuccess: j => { onDone(); if (j.status === 'failed') onError(new Error(j.error ?? 'Push failed')); else onClose(); }, onError });
  return (
    <Dialog title={`Push version ${d.approvedVersion} to Shopify`} onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" loading={m.isPending} disabled={!shop.trim()} onClick={() => m.mutate()}>Create draft in Shopify</Button></>}>
      <div className="stack">
        <p style={{ margin: 0 }}>This creates a <b>draft</b> product and <b>unpublished</b> pages in your store. Shoppers will not see anything until you publish it yourself in Shopify.</p>
        <TextField label="Type your store domain to confirm" placeholder="your-store.myshopify.com" value={shop} onChange={e => setShop(e.target.value)} autoFocus />
        {m.isPending && <JobProgress job={job ?? { status: 'running', progress: 'Starting', error: null }} />}
      </div>
    </Dialog>
  );
}
