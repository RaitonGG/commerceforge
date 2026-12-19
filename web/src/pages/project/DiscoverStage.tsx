import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Pencil, Repeat, Check } from 'lucide-react';
import { get, put, post } from '../../lib/api';
import { DiscoverBrowser, AdCard, AdDrawer, type Group, type Ad } from '../../components/discover';
import { Button, Badge, Notice, Dialog, TextField, useErrorToast, useToast } from '../../components/ui';
import { StageIntro } from './ProjectPage';

export default function DiscoverStage({ project: p }: { project: any }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const onError = useErrorToast();
  const [browsing, setBrowsing] = useState(!p.product);
  const [openAd, setOpenAd] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const refs = useQuery({ queryKey: ['refs', p.id], queryFn: () => get<(Ad & { role: string })[]>(`/api/projects/${p.id}/references`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['project', p.id] }); qc.invalidateQueries({ queryKey: ['refs', p.id] }); };
  const select = useMutation({ mutationFn: (g: Group) => post(`/api/projects/${p.id}/select-group`, { groupId: g.id }), onSuccess: () => { refresh(); setBrowsing(false); toast({ text: 'Product, reference ads and landing pages saved to the project' }); }, onError });
  const setRefs = useMutation({ mutationFn: (ids: string[]) => put(`/api/projects/${p.id}/references`, { adIds: ids }), onSuccess: refresh, onError });
  const references = (refs.data ?? []).filter(a => a.role === 'reference').map(a => a.id);
  const toggle = (id: string) => setRefs.mutate(references.includes(id) ? references.filter(x => x !== id) : [...references, id]);
  const stage = p.stages.find((s: any) => s.id === 'discover');

  return (
    <div>
      <StageIntro title="Discover" text="Choose the product this project is about. The group's ads become your evidence and references; their landing pages and wording flow into the later stages." stale={stage.stale}
        actions={p.product && !browsing ? <><Button variant="outlined" icon={<Repeat size={18} />} onClick={() => setBrowsing(true)}>Change product</Button><Button variant="filled" icon={<ArrowRight size={18} />} onClick={() => nav(`/projects/${p.id}/source`)}>Continue to Source</Button></> : undefined} />
      {browsing ? (
        <div className="stack">
          {p.product && <Notice tone="info" action={<Button size="sm" variant="text" onClick={() => setBrowsing(false)}>Keep current</Button>}>Choosing another group replaces the product and reference ads. Supplier, store and creative work stays, and is marked for review.</Notice>}
          {!p.product && !p.isSample && <Notice tone="neutral" title="Already know your product?" action={<Button size="sm" variant="tonal" icon={<Pencil size={14} />} onClick={() => setEditing(true)}>Enter it yourself</Button>}>Type its name and keywords and go straight to suppliers. You can attach ads from the libraries later.</Notice>}
          <DiscoverBrowser sampleOnly={p.isSample} excludeSample={!p.isSample} onUseGroup={g => select.mutate(g)} useLabel={select.isPending ? 'Saving…' : 'Use for this project'} onEnterProduct={p.isSample ? undefined : () => setEditing(true)} />
        </div>
      ) : (
        <div className="split">
          <div className="stack lg">
            <section className="stack">
              <div className="row between"><h3 className="section-title" style={{ margin: 0 }}>Ads for this product</h3><span className="muted small">{references.length} of {refs.data?.length ?? 0} ads marked as reference</span></div>
              <p className="muted small" style={{ margin: 0 }}>Reference ads shape your own concepts in Create (hook style, structure, pacing). Their media is never reused.</p>
              <div className="grid auto-s">{(refs.data ?? []).map(a => <AdCard key={a.id} ad={a} onOpen={() => setOpenAd(a.id)} selected={references.includes(a.id)} onToggle={() => toggle(a.id)} hideSample={p.isSample} />)}</div>
            </section>
          </div>
          <aside className="stack">
            <section className="card">
              <div className="card-head"><h3>Product</h3><Button size="sm" variant="text" icon={<Pencil size={14} />} onClick={() => setEditing(true)}>Edit</Button></div>
              <div className="card-body stack">
                <div style={{ font: 'var(--t-title-m)' }}>{p.product?.name}</div>
                {p.product?.keywords?.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{p.product.keywords.map((k: string) => <Badge key={k} tone="outline">{k}</Badge>)}</div>}
                {p.product?.landingUrls?.length > 0 && <div className="stack sm"><span className="eyebrow">Landing pages seen</span>{p.product.landingUrls.slice(0, 5).map((u: string) => <span key={u} className="small ellipsis muted" style={{ display: 'block', maxWidth: '100%' }}>{u.replace(/^https?:\/\//, '')}</span>)}</div>}
                <div className="row small muted"><Check size={14} className="qa-ok" />Flows into Source, Build and Create automatically.</div>
              </div>
            </section>
            <Button variant="tonal" size="lg" icon={<ArrowRight size={18} />} onClick={() => nav(`/projects/${p.id}/source`)}>Find suppliers</Button>
          </aside>
        </div>
      )}
      {openAd && <AdDrawer id={openAd} onClose={() => setOpenAd(null)} />}
      {editing && <EditProduct p={p} onClose={() => setEditing(false)} onSaved={() => setBrowsing(false)} />}
    </div>
  );
}

function EditProduct({ p, onClose, onSaved }: { p: any; onClose: () => void; onSaved?: () => void }) {
  const [name, setName] = useState(p.product?.name ?? '');
  const [keywords, setKeywords] = useState((p.product?.keywords ?? []).join(', '));
  const [attributes, setAttributes] = useState((p.product?.attributes ?? []).join(', '));
  const qc = useQueryClient();
  const onError = useErrorToast();
  const m = useMutation({ mutationFn: () => put(`/api/projects/${p.id}/product`, { name, keywords: keywords.split(',').map((s: string) => s.trim()).filter(Boolean), attributes: attributes.split(',').map((s: string) => s.trim()).filter(Boolean) }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['project', p.id] }); onSaved?.(); onClose(); }, onError });
  return (
    <Dialog title={p.product ? 'Edit product' : 'Your product'} onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" loading={m.isPending} disabled={!name.trim()} onClick={() => m.mutate()}>Save</Button></>}>
      <div className="stack">
        <TextField label="Product name" value={name} onChange={e => setName(e.target.value)} />
        <TextField label="Keywords" hint="Comma separated. Used to match suppliers." value={keywords} onChange={e => setKeywords(e.target.value)} />
        <TextField label="Attributes" hint="e.g. USB-C, 3 speeds. Used to check supplier matches." value={attributes} onChange={e => setAttributes(e.target.value)} />
        <Notice tone="neutral">Changing the product marks supplier, store and creative work for review. Nothing approved is overwritten.</Notice>
      </div>
    </Dialog>
  );
}
