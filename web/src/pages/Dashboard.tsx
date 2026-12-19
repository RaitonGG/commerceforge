import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FlaskConical, Plus, Radar, AlertTriangle, PlugZap, Activity } from 'lucide-react';
import { get, post } from '../lib/api';
import { PageHead } from '../components/Shell';
import { Button, Badge, SampleBadge, Status, Empty, PageLoading, ErrorState, useErrorToast, Spinner } from '../components/ui';
import { ago, titleCase } from '../lib/format';
import { useSession } from '../lib/session';
import { NewProjectButton } from './Projects';
import { StageDots } from './project/StageDots';

const ACTION_LABEL: Record<string, string> = {
  'project.created': 'Created the project', 'discover.product_selected': 'Chose a product', 'source.searched': 'Searched suppliers', 'build.generated': 'Generated a store draft',
  'build.approved': 'Approved a store version', 'create.approved': 'Approved a creative', 'launch.draft_created': 'Drafted a campaign', 'launch.authorized': 'Authorized spend',
  'launch.published': 'Published a campaign', 'launch.paused': 'Paused a campaign', 'onboarding.sample_created': 'Opened the sample project', 'discover.references_updated': 'Updated reference ads',
};

export default function Dashboard() {
  const { me } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => get('/api/dashboard') });
  const sample = useMutation({ mutationFn: () => post('/api/onboarding/sample'), onSuccess: (p: any) => { qc.invalidateQueries(); nav(`/projects/${p.id}/discover`); }, onError });
  if (q.isLoading) return <PageLoading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const real = d.projects.filter((p: any) => !p.isSample);
  const sampleProject = d.projects.find((p: any) => p.isSample);
  const first = d.projects.length === 0;
  const demo = !!me.sampleMode;
  return (
    <>
      <PageHead title={`Good to see you, ${me.user?.name.split(' ')[0]}`} sub={first ? (demo ? 'Start with the guided sample, or create a project for a product you already have in mind.' : 'Connect your accounts, then find a product or start from one you already sell.') : 'Pick up where you left off.'}
        actions={<><Button variant="outlined" icon={<Radar size={18} />} onClick={() => nav('/discover')}>Discover products</Button><NewProjectButton /></>} />

      {first && (
        <section className="card" style={{ overflow: 'hidden', marginBottom: 24 }}>
          <div className="grid c2" style={{ gap: 0 }}>
            <div className="card-body stack lg" style={{ padding: 32 }}>
              {demo ? (<>
                <span className="eyebrow">Guided sample</span>
                <h2 style={{ font: 'var(--t-title-l)', margin: 0 }}>Walk a product from ad to campaign draft</h2>
                <p className="muted" style={{ margin: 0 }}>A separate project filled with fictional ads and suppliers. Every screen is labelled “Sample data”, and nothing in it can be published or spend money.</p>
                <div className="row wrap"><Button variant="filled" size="lg" icon={sample.isPending ? undefined : <FlaskConical size={18} />} loading={sample.isPending} onClick={() => sample.mutate()}>Open the sample project</Button><NewProjectButton variant="text" label="Skip, start my own" /></div>
              </>) : (<>
                <span className="eyebrow">Get started</span>
                <h2 style={{ font: 'var(--t-title-l)', margin: 0 }}>From a winning ad to a campaign draft</h2>
                <p className="muted" style={{ margin: 0 }}>Connect the Meta or TikTok ad library to see what is selling, and a supplier to check the numbers. Already have a product? Start a project with it now.</p>
                <div className="row wrap"><Button variant="filled" size="lg" icon={<PlugZap size={18} />} onClick={() => nav("/integrations")}>Connect your accounts</Button><NewProjectButton variant="text" label="Start with my own product" /></div>
              </>)}
            </div>
            <div style={{ background: 'var(--surface-c-low)', padding: 32, borderLeft: '1px solid var(--outline-variant)' }}>
              <ol className="stack" style={{ margin: 0, paddingLeft: 18 }}>
                <li><b>Discover</b> <span className="muted">— open a product group backed by several advertisers.</span></li>
                <li><b>Source</b> <span className="muted">— compare suppliers; the break-even ROAS updates as you go.</span></li>
                <li><b>Build</b> <span className="muted">— a store draft is written from the product and supplier.</span></li>
                <li><b>Create</b> <span className="muted">— three original ad concepts, rendered to video in your browser.</span></li>
                <li><b>Launch</b> <span className="muted">— a campaign draft that stops at the spend authorization.</span></li>
              </ol>
            </div>
          </div>
        </section>
      )}

      {d.pending.length > 0 && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="card-head"><h2>Needs your attention</h2><Badge>{d.pending.length}</Badge></div>
          <div className="list">
            {d.pending.slice(0, 6).map((x: any, i: number) => (
              <Link key={i} to={`/projects/${x.projectId}/${x.stage}`} className="list-item">
                <AlertTriangle size={18} className="qa-warn" aria-hidden />
                <div className="grow"><div className="row"><b>{x.projectName}</b>{x.isSample && <SampleBadge />}<span className="muted">· {x.label}</span></div><div className="muted small">{x.summary}</div></div>
                <ArrowRight size={18} aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      )}

      {!first && (
        <section style={{ marginBottom: 24 }}>
          <div className="row between" style={{ marginBottom: 12 }}><h2 className="section-title" style={{ margin: 0 }}>Projects</h2><Link to="/projects" className="btn text sm">All projects</Link></div>
          <div className="grid auto">
            {[...real, ...(sampleProject ? [sampleProject] : [])].slice(0, 6).map((p: any) => <ProjectCard key={p.id} p={p} />)}
            {real.length === 0 && !first && (
              <div className="card pad stack first-project">
                <b>Your first real project</b>
                <ol className="first-steps">
                  <li><span className="n">1</span><span><b>Pick a product</b><span className="muted"> from a group of ads in Discover, or name one you already sell.</span></span></li>
                  <li><span className="n">2</span><span><b>Check the numbers</b><span className="muted"> with supplier offers and a break-even ROAS.</span></span></li>
                  <li><span className="n">3</span><span><b>Build, create, launch</b><span className="muted"> — nothing is published or spent until you authorize it.</span></span></li>
                </ol>
                <div className="row wrap"><NewProjectButton variant="tonal" /><Link to="/discover" className="btn text">Browse ads</Link></div>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="grid dash-row">
        <section className="card">
          <div className="card-head"><h2>Plan</h2><Link to="/billing" className="btn text sm">Details</Link></div>
          <div className="card-body stack">
            <div className="row between"><span style={{ font: 'var(--t-title-m)' }}>{d.plan.name}</span>{d.mode === 'hosted' && <Status value={d.plan.status} />}</div>
            <div className="muted">{d.plan.activeProjects === null ? 'Unlimited active projects' : `${real.length} of ${d.plan.activeProjects} active product${d.plan.activeProjects === 1 ? '' : 's'}`}</div>
            {d.usage && <div className="muted small">Video renders this month: {d.usage.mediaRendersThisMonth}</div>}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Connections</h2><Link to="/integrations" className="btn text sm">Manage</Link></div>
          <div className="card-body">
            {d.connections.length === 0 ? <div className="stack sm"><span className="muted">No providers connected yet. Built-in templates write stores and ad concepts without any.</span><Link to="/integrations" className="row"><PlugZap size={16} />Connect a provider</Link></div> :
              <ul className="stack sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{d.connections.map((c: any) => <li key={c.provider} className="row between"><span>{titleCase(c.provider)}</span><Status value={c.status} /></li>)}</ul>}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Recent activity</h2></div>
          <div className="card-body">
            {d.recent.length === 0 ? <span className="muted">Nothing yet.</span> :
              <ul className="stack sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{d.recent.slice(0, 6).map((r: any, i: number) => <li key={i} className="row top"><Activity size={14} className="muted" style={{ marginTop: 3 }} aria-hidden /><div className="grow"><div className="ellipsis">{ACTION_LABEL[r.action] ?? titleCase(r.action.split('.').pop())}{r.pname ? <span className="muted"> · {r.pname}</span> : null}</div><div className="muted small">{ago(r.at)}</div></div></li>)}</ul>}
          </div>
        </section>
      </div>
      {d.jobs.some((j: any) => j.status === 'running' || j.status === 'queued') && <div className="row muted small" style={{ marginTop: 16 }}><Spinner size={14} />Background work is running.</div>}
    </>
  );
}

export function ProjectCard({ p }: { p: any }) {
  const next = p.stages.find((s: any) => s.id === p.next) ?? p.stages[0];
  return (
    <Link to={`/projects/${p.id}`} className="card hover-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div className="media ratio-169" style={{ borderRadius: 0 }}>
        {p.thumbnail ? <img src={p.thumbnail} alt="" loading="lazy" /> : <div style={{ display: 'grid', placeItems: 'center', height: '100%' }} className="muted"><Plus size={28} aria-hidden /></div>}
        <div className="overlay">{p.isSample && <SampleBadge />}{p.status === 'archived' && <Badge>Archived</Badge>}</div>
      </div>
      <div className="card-body stack sm">
        <div className="row between"><b className="ellipsis">{p.name}</b></div>
        <div className="muted small ellipsis">{p.product?.name ?? 'No product chosen yet'}</div>
        <StageDots stages={p.stages} />
        <div className="row between small"><span className="muted">Next: <b style={{ color: 'var(--on-surface)' }}>{next?.label}</b></span><span className="muted">{ago(p.updatedAt)}</span></div>
      </div>
    </Link>
  );
}
