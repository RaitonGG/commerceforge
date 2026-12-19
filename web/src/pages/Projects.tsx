import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, MoreVertical, Copy, Archive, ArchiveRestore, Download, Trash2, Pencil, FolderOpen } from 'lucide-react';
import { get, post, patch, del, put } from '../lib/api';
import { PageHead } from '../components/Shell';
import { Button, Dialog, TextField, Empty, PageLoading, ErrorState, SampleBadge, Badge, useToast, useErrorToast, Segmented, Notice } from '../components/ui';
import { ago } from '../lib/format';
import { StageDots } from './project/StageDots';
import { useSession } from '../lib/session';

const MARKETS = ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'IE', 'PL', 'BE', 'AT'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SEK', 'PLN'];

/** A project starts from research: find the product first, name the project after picking it. */
export function NewProjectButton({ variant = 'filled', label = 'New project' }: { variant?: 'filled' | 'tonal' | 'text'; label?: string }) {
  const nav = useNavigate();
  return <Button variant={variant} icon={variant !== 'text' ? <Plus size={18} /> : undefined} onClick={() => nav('/discover?new=1')}>{label}</Button>;
}

/** Skip research: the seller already knows the product. The project is named after it. */
export function KnownProductDialog({ onClose }: { onClose: () => void }) {
  const { me } = useSession();
  const defaults = me.org?.settings?.defaults ?? {};
  const [product, setProduct] = useState('');
  const [keywords, setKeywords] = useState('');
  const [market, setMarket] = useState<string>(defaults.market ?? 'US');
  const [currency, setCurrency] = useState<string>(defaults.currency ?? 'USD');
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async () => {
      const p = await post('/api/projects', { name: product.trim(), market, currency });
      const kw = keywords.split(',').map(s => s.trim()).filter(Boolean);
      await put(`/api/projects/${p.id}/product`, { name: product.trim(), ...(kw.length ? { keywords: kw } : {}) });
      return p;
    },
    onSuccess: (p: any) => { qc.invalidateQueries(); onClose(); nav(`/projects/${p.id}/source`); },
    onError: (e: any) => setErr(e.message),
  });
  return (
    <Dialog title="Start with a product you know" onClose={onClose}
      actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" loading={m.isPending} disabled={!product.trim()} onClick={() => m.mutate()}>Find suppliers</Button></>}>
      <div className="stack">
        <TextField label="Product" autoFocus value={product} onChange={e => setProduct(e.target.value)} placeholder="e.g. Portable neck fan" maxLength={120} hint="The project gets this name. You can rename it later." />
        <TextField label="Keywords (optional)" value={keywords} onChange={e => setKeywords(e.target.value)} placeholder="neck fan, bladeless fan" hint="Comma separated. Used to match suppliers." />
        <div className="grid c2">
          <div className="field"><label htmlFor="kp-market">Target market</label><select id="kp-market" className="select" value={market} onChange={e => setMarket(e.target.value)}>{MARKETS.map(x => <option key={x}>{x}</option>)}</select></div>
          <div className="field"><label htmlFor="kp-cur">Store currency</label><select id="kp-cur" className="select" value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(x => <option key={x}>{x}</option>)}</select></div>
        </div>
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Dialog>
  );
}

export function NewProjectDialog({ onClose, fromGroup }: { onClose: () => void; fromGroup?: { id: string; name: string } }) {
  const { me } = useSession();
  const defaults = me.org?.settings?.defaults ?? {};
  const [name, setName] = useState(fromGroup?.name ?? '');
  const [market, setMarket] = useState<string>(defaults.market ?? 'US');
  const [currency, setCurrency] = useState<string>(defaults.currency ?? 'USD');
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async () => {
      const p = await post('/api/projects', { name, market, currency });
      if (fromGroup) await post(`/api/projects/${p.id}/select-group`, { groupId: fromGroup.id });
      return p;
    },
    onSuccess: (p: any) => { qc.invalidateQueries(); onClose(); nav(`/projects/${p.id}/${fromGroup ? 'source' : 'discover'}`); },
    onError: (e: any) => setErr(e.message),
  });
  return (
    <Dialog title={fromGroup ? 'Start a project from this product' : 'New project'} onClose={onClose}
      actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" loading={m.isPending} disabled={!name.trim()} onClick={() => m.mutate()}>Create project</Button></>}>
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>{fromGroup ? 'The product name, its ads and landing pages carry into the project. You will not need to retype them.' : 'One project follows one product through all five stages.'}</p>
        <TextField label="Project name" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Portable neck fan" maxLength={120} />
        <div className="grid c2">
          <div className="field"><label htmlFor="np-market">Target market</label><select id="np-market" className="select" value={market} onChange={e => setMarket(e.target.value)}>{MARKETS.map(x => <option key={x}>{x}</option>)}</select></div>
          <div className="field"><label htmlFor="np-cur">Store currency</label><select id="np-cur" className="select" value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(x => <option key={x}>{x}</option>)}</select></div>
        </div>
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Dialog>
  );
}

export function ProjectMenu({ p, onRename }: { p: any; onRename?: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const nav = useNavigate();
  const act = useMutation({
    mutationFn: async (a: 'duplicate' | 'archive' | 'unarchive') => post(`/api/projects/${p.id}/${a}`),
    onSuccess: (r: any, a) => { qc.invalidateQueries(); toast({ text: a === 'duplicate' ? 'Project duplicated' : a === 'archive' ? 'Project archived' : 'Project restored' }); if (a === 'duplicate') nav(`/projects/${r.id}`); },
    onError,
  });
  const item = (icon: React.ReactNode, label: string, fn: () => void) => <button role="menuitem" onClick={() => { setOpen(false); fn(); }}>{icon}{label}</button>;
  return (
    <div style={{ position: 'relative' }} onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
      <Button variant="text" aria-label={`Actions for ${p.name}`} aria-haspopup="menu" aria-expanded={open} icon={<MoreVertical size={18} />} onClick={() => setOpen(o => !o)} />
      {open && <>
        <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
        <div className="menu" role="menu" style={{ right: 0, top: 44 }}>
          {onRename && item(<Pencil size={16} />, 'Rename', onRename)}
          {item(<Copy size={16} />, 'Duplicate', () => act.mutate('duplicate'))}
          {p.status === 'active' ? item(<Archive size={16} />, 'Archive', () => act.mutate('archive')) : item(<ArchiveRestore size={16} />, 'Restore', () => act.mutate('unarchive'))}
          {item(<Download size={16} />, 'Export JSON', () => { window.location.href = `/api/projects/${p.id}/export`; })}
          {item(<Trash2 size={16} />, 'Delete…', () => setConfirmDelete(true))}
        </div>
      </>}
      {confirmDelete && <DeleteDialog p={p} onClose={() => setConfirmDelete(false)} />}
    </div>
  );
}

function DeleteDialog({ p, onClose }: { p: any; onClose: () => void }) {
  const [text, setText] = useState('');
  const qc = useQueryClient();
  const nav = useNavigate();
  const onError = useErrorToast();
  const m = useMutation({ mutationFn: () => del(`/api/projects/${p.id}`, { confirm: text }), onSuccess: () => { qc.invalidateQueries(); onClose(); nav('/projects'); }, onError });
  return (
    <Dialog title="Delete this project?" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={text !== p.name} loading={m.isPending} onClick={() => m.mutate()}>Delete permanently</Button></>}>
      <div className="stack">
        <p style={{ margin: 0 }}>This removes the project, its store versions, creatives and campaign drafts. It cannot be undone. Archive it instead if you may come back to it.</p>
        <TextField label={<>Type <b>{p.name}</b> to confirm</>} value={text} onChange={e => setText(e.target.value)} autoFocus />
      </div>
    </Dialog>
  );
}

export function RenameDialog({ p, onClose }: { p: any; onClose: () => void }) {
  const [name, setName] = useState(p.name);
  const qc = useQueryClient();
  const onError = useErrorToast();
  const m = useMutation({ mutationFn: () => patch(`/api/projects/${p.id}`, { name }), onSuccess: () => { qc.invalidateQueries(); onClose(); }, onError });
  return <Dialog title="Rename project" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" disabled={!name.trim()} loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}><TextField label="Name" value={name} onChange={e => setName(e.target.value)} autoFocus maxLength={120} /></Dialog>;
}

export default function Projects() {
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [q, setQ] = useState('');
  const [renaming, setRenaming] = useState<any>(null);
  const list = useQuery({ queryKey: ['projects', status], queryFn: () => get(`/api/projects?status=${status}`) });
  return (
    <>
      <PageHead title="Projects" sub="Each project takes one product from discovery to launch. Changes upstream mark later stages for review; nothing approved is overwritten." actions={<NewProjectButton />} />
      <div className="row wrap between" style={{ marginBottom: 16 }}>
        <Segmented label="Project status" value={status} onChange={setStatus} options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} />
        <div className="search" style={{ width: 'min(320px, 100%)' }}><Search size={18} aria-hidden /><input className="input sm" placeholder="Search projects" aria-label="Search projects" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {list.isLoading ? <PageLoading /> : list.error ? <ErrorState error={list.error} retry={() => list.refetch()} /> : (() => {
        const rows = (list.data as any[]).filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.product?.name?.toLowerCase().includes(q.toLowerCase()));
        if (!rows.length) return <div className="card"><Empty icon={<FolderOpen size={28} />} title={status === 'archived' ? 'No archived projects' : q ? 'No projects match' : 'No projects yet'} action={status === 'active' && !q ? <NewProjectButton variant="tonal" /> : undefined}>{status === 'active' && !q ? 'Create one, or start from a product group in Discover.' : undefined}</Empty></div>;
        return (
          <div className="card table-wrap">
            <table className="table">
              <thead><tr><th>Project</th><th>Progress</th><th>Next step</th><th>Market</th><th>Updated</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map(p => {
                  const next = p.stages.find((s: any) => s.id === p.next);
                  const stale = p.stages.filter((s: any) => s.stale.length).length;
                  return (
                    <tr key={p.id}>
                      <td><Link to={`/projects/${p.id}`} className="row" style={{ color: 'inherit', gap: 12 }}><span className="thumb">{p.thumbnail && <img src={p.thumbnail} alt="" />}</span><span className="stack" style={{ gap: 2 }}><b>{p.name}</b><span className="muted small">{p.product?.name ?? 'No product yet'}</span></span></Link></td>
                      <td style={{ minWidth: 160 }}><StageDots stages={p.stages} /></td>
                      <td><div className="row">{next?.label}{stale > 0 && <Badge tone="warning">{stale} stale</Badge>}{p.isSample && <SampleBadge />}</div></td>
                      <td className="muted">{p.market} · {p.currency}</td>
                      <td className="muted">{ago(p.updatedAt)}</td>
                      <td className="r"><ProjectMenu p={p} onRename={() => setRenaming(p)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })()}
      {renaming && <RenameDialog p={renaming} onClose={() => setRenaming(null)} />}
    </>
  );
}
