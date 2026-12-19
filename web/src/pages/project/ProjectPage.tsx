import { Suspense, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, AlertTriangle, Check, Loader2, History } from 'lucide-react';
import { get } from '../../lib/api';
import { PageLoading, ErrorState, SampleBadge, Badge, Button, Drawer } from '../../components/ui';
import { ProjectMenu, RenameDialog } from '../Projects';
import { ago, titleCase } from '../../lib/format';

import { page } from '../../lib/page';
const DiscoverStage = page(() => import('./DiscoverStage'));
const SourceStage = page(() => import('./SourceStage'));
const BuildStage = page(() => import('./BuildStage'));
const CreateStage = page(() => import('./CreateStage'));
const LaunchStage = page(() => import('./LaunchStage'));
const STAGE_COMPONENTS: Record<string, React.ComponentType<{ project: any }>> = { discover: DiscoverStage, source: SourceStage, build: BuildStage, create: CreateStage, launch: LaunchStage };

const STATUS_TEXT: Record<string, string> = { not_started: 'Not started', ready: 'Ready', processing: 'Working', needs_input: 'Needs input', review: 'Review', approved: 'Approved', completed: 'Done', blocked: 'Waiting', failed: 'Failed' };

export function useProject(id: string) {
  return useQuery({ queryKey: ['project', id], queryFn: () => get(`/api/projects/${id}`), refetchInterval: (q) => (q.state.data as any)?.stages?.some((s: any) => s.status === 'processing') ? 1500 : false });
}

export default function ProjectPage() {
  const { id = '', stage } = useParams();
  const q = useProject(id);
  const [renaming, setRenaming] = useState(false);
  const [history, setHistory] = useState(false);
  if (q.isLoading) return <PageLoading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const p = q.data;
  if (!stage || !STAGE_COMPONENTS[stage]) return <Navigate to={`/projects/${id}/${p.next ?? 'discover'}`} replace />;
  const Stage = STAGE_COMPONENTS[stage];
  return (
    <>
      <header className="page-head" style={{ marginBottom: 20 }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <nav className="crumbs" aria-label="Breadcrumb" style={{ marginBottom: 6 }}><Link to="/projects">Projects</Link><ChevronRight size={14} aria-hidden /><span className="here">{p.name}</span></nav>
          <div className="row wrap" style={{ gap: 12 }}>
            <h1 className="ellipsis" style={{ maxWidth: '100%' }}>{p.name}</h1>
            {p.isSample && <SampleBadge />}
            {p.status === 'archived' && <Badge>Archived</Badge>}
          </div>
          <p>{p.product?.name ? <>Product: <b style={{ color: 'var(--on-surface)' }}>{p.product.name}</b> · </> : null}{p.market} · {p.currency} · updated {ago(p.updatedAt)}</p>
        </div>
        <div className="row"><Button variant="text" icon={<History size={18} />} onClick={() => setHistory(true)}>History</Button><ProjectMenu p={p} onRename={() => setRenaming(true)} /></div>
      </header>
      {p.isSample && <div className="sample-bar" role="note"><AlertTriangle size={16} aria-hidden /><span>Sample project: fictional data<span className="long"> (ads, suppliers and numbers) to explore end to end</span>. Nothing here is ever published or spent.</span></div>}
      <nav className="stepper" aria-label="Pipeline stages">
        {p.stages.map((s: any, i: number) => (
          <Link key={s.id} to={`/projects/${id}/${s.id}`} title={`${s.label}: ${STATUS_TEXT[s.status] ?? titleCase(s.status)}${s.summary ? ` — ${s.summary}` : ''}`} className={`step ${s.status} ${stage === s.id ? 'active' : ''}`} aria-current={stage === s.id ? 'step' : undefined}>
            <span className="top"><span className="n">{s.status === 'completed' || s.status === 'approved' ? <Check size={13} aria-hidden /> : s.status === 'processing' ? <Loader2 size={13} className="spin" style={{ animation: 'spin .8s linear infinite' }} aria-hidden /> : i + 1}</span><span className="name">{s.label}</span></span>
            <span className="sum" title={s.stale.length ? s.stale.join(' ') : s.summary ?? undefined}>{s.stale.length ? 'Out of date' : STATUS_TEXT[s.status] ?? titleCase(s.status)}</span>
            {s.stale.length > 0 && <span className="stale" title={s.stale.join(' ')}><AlertTriangle size={14} className="qa-warn" aria-label="Needs review: upstream changed" /></span>}
          </Link>
        ))}
      </nav>
      <Suspense fallback={<PageLoading />}><Stage project={p} /></Suspense>
      {renaming && <RenameDialog p={p} onClose={() => setRenaming(false)} />}
      {history && <HistoryDrawer id={id} onClose={() => setHistory(false)} />}
    </>
  );
}

function HistoryDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['project-activity', id], queryFn: () => get<any[]>(`/api/projects/${id}/activity`) });
  return (
    <Drawer title="Project history" onClose={onClose}>
      <ol className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {(q.data ?? []).map((a, i) => (
          <li key={i} className="row top" style={{ gap: 12 }}>
            <span className="dot" style={{ marginTop: 6 }} />
            <div className="grow"><div>{titleCase(a.action.split('.').slice(1).join(' ') || a.action)}</div><div className="small muted">{a.name ?? 'System'} · {new Date(a.at).toLocaleString()}</div>
              {Object.keys(a.detail ?? {}).length > 0 && <div className="small muted mono" style={{ overflowWrap: 'anywhere' }}>{Object.entries(a.detail).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ')}</div>}
            </div>
          </li>
        ))}
      </ol>
    </Drawer>
  );
}

export function StageIntro({ title, text, actions, stale }: { title: string; text: string; actions?: React.ReactNode; stale?: string[] }) {
  return (
    <div className="stack" style={{ marginBottom: 20 }}>
      <div className="row wrap between top stage-intro-row">
        <div className="grow"><h2 style={{ font: 'var(--t-title-l)', margin: 0 }}>{title}</h2><p className="muted" style={{ margin: '4px 0 0', maxWidth: '75ch' }}>{text}</p></div>
        {actions && <div className="row wrap">{actions}</div>}
      </div>
      {stale && stale.length > 0 && <div className="notice warning" role="status"><AlertTriangle size={18} aria-hidden /><div><b>Review needed.</b> {stale.join(' ')} Approved work has been kept as it was.</div></div>}
    </div>
  );
}
