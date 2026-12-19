import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Check, Server, ExternalLink } from 'lucide-react';
import { get, post } from '../lib/api';
import { PageHead } from '../components/Shell';
import { Button, Badge, Notice, PageLoading, ErrorState, Meter, useErrorToast } from '../components/ui';
import { money } from '../lib/format';

export default function Billing() {
  const q = useQuery({ queryKey: ['billing'], queryFn: () => get('/api/billing') });
  const ref = useQuery({ queryKey: ['referrals'], queryFn: () => get('/api/referrals') });
  const [params] = useSearchParams();
  const onError = useErrorToast();
  const checkout = useMutation({ mutationFn: (planId: string) => post('/api/billing/checkout', { planId }), onSuccess: (r: any) => { window.location.href = r.url; }, onError });
  const portal = useMutation({ mutationFn: () => post('/api/billing/portal'), onSuccess: (r: any) => { window.location.href = r.url; }, onError });
  if (q.isLoading) return <PageLoading />;
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  const self = d.mode === 'self-hosted';
  const hosting = ref.data?.hosting;
  return (
    <>
      <PageHead title="Plan" sub={self ? 'You run CommerceForge on your own server. Every stage and every feature is included, with no limits from us.' : 'Every hosted plan has all five stages, unlimited video renders and AI agents over MCP. AI runs on your own key or local model, so there are no AI credits to run out of.'} />
      {params.get('checkout') === 'success' && <div style={{ marginBottom: 16 }}><Notice tone="success">Thanks. Your plan updates as soon as the payment provider confirms it.</Notice></div>}
      {!self && (
        <section className="card" style={{ marginBottom: 24 }}>
          <div className="card-head"><h3>Current plan: {d.plan.plan.name}</h3><Badge tone={d.plan.active ? 'success' : 'warning'}>{d.plan.active ? 'Active' : d.plan.status === 'none' ? 'No subscription' : d.plan.status}</Badge></div>
          <div className="card-body grid c3">
            <UsageStat label="Active products" value={d.usage.activeProjects} max={d.plan.plan.activeProjects} />
            <UsageStat label="Team members" value={d.usage.members} max={d.plan.plan.teamMembers} />
            <UsageStat label="Video renders this month" value={d.usage.mediaRendersThisMonth} max={d.plan.plan.monthlyMediaRenders} />
          </div>
          {d.subscription?.customer_ref && <div className="card-body" style={{ paddingTop: 0 }}><Button variant="outlined" loading={portal.isPending} onClick={() => portal.mutate()}>Manage billing</Button></div>}
        </section>
      )}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', alignItems: 'stretch' }}>
        <PlanCard plan={d.selfHosted} current={self} highlight={self}
          action={<div className="stack sm">
            {self ? <span><Badge tone="success">Your edition</Badge></span> : <span className="small muted">Run it yourself with Docker Compose. See the README in the source code.</span>}
            {hosting && <><a className="btn text sm" href={hosting.url} target="_blank" rel="noreferrer noopener sponsored" onClick={() => post('/api/affiliate/click', { program: 'hostinger', context: 'self_hosting' }).catch(() => {})}><Server size={14} />Need a server? Hostinger <ExternalLink size={12} /></a><span className="small muted">{hosting.disclosure}</span></>}
          </div>}
/>
        {d.plans.map((p: any, i: number) => (
          <PlanCard key={p.id} plan={p} tier={i} tiers={d.plans.length} current={!self && d.plan.active && d.plan.plan.id === p.id}
            action={self ? <span className="small muted">Available on the hosted edition.</span> :
              d.plan.active && d.plan.plan.id === p.id ? <Badge tone="success">Current</Badge> :
              <Button variant={p.id === 'growth' ? 'filled' : 'outlined'} disabled={!d.checkoutAvailable} loading={checkout.isPending && checkout.variables === p.id} onClick={() => checkout.mutate(p.id)}>{d.plan.active ? 'Switch' : 'Choose'} {p.name}</Button>} />
        ))}
      </div>
      {!self && !d.checkoutAvailable && <div style={{ marginTop: 16 }}><Notice tone="neutral">Checkout is not configured on this server yet.</Notice></div>}
      <p className="small muted" style={{ marginTop: 24, maxWidth: 680 }}>Advertising spend is billed by Meta or TikTok directly to your ad account. Store, supplier and AI provider costs are billed by those providers. Plans never include or charge ad spend.</p>
    </>
  );
}

function UsageStat({ label, value, max }: { label: string; value: number; max: number | null }) {
  return (
    <div className="stack sm">
      <span className="small muted">{label}</span>
      <b className="num">{value}{max === null ? <span className="muted small"> · unlimited</span> : <span className="muted small"> of {max}</span>}</b>
      {max !== null && <Meter label={label} value={value} max={max} />}
    </div>
  );
}

/** Credit wording by tier, cheapest first. Amounts are not shown on purpose. */
function creditsLine(tier: number, tiers: number): string {
  if (tier === 0) return 'AI credits every month';
  if (tier === tiers - 1 && tiers > 2) return 'The most AI credits every month';
  return 'More AI credits every month';
}

function PlanCard({ plan, current, highlight, action, extra, tier = 0, tiers = 1 }: { plan: any; current?: boolean; highlight?: boolean; action: React.ReactNode; extra?: string[]; tier?: number; tiers?: number }) {
  // Paid plans include monthly AI credits (10% of the price, server/src/core/credits.ts); the card names no amount.
  const features: string[] = extra ?? [...(plan.priceCents > 0 ? [creditsLine(tier, tiers)] : []), ...(plan.features ?? [])];
  return (
    <article className="card" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14, border: current || highlight ? '1.5px solid var(--primary)' : undefined }}>
      <div className="stack" style={{ gap: 4 }}><b style={{ font: 'var(--t-title-m)' }}>{plan.name}</b><span className="small muted">{plan.blurb}</span></div>
      <div className="row" style={{ alignItems: 'baseline', gap: 4 }}><span className="num" style={{ font: 'var(--t-headline)', letterSpacing: '-0.02em' }}>{plan.priceCents === 0 ? money(0, plan.currency ?? 'EUR', { whole: true }) : money(plan.priceCents, plan.currency).replace(/\.00$/, '')}</span><span className="muted small">{plan.priceCents === 0 ? 'no subscription' : `/ ${plan.interval}`}</span></div>
      <ul className="checklist small" style={{ flex: 1 }}>{features.map(f => <li key={f}><Check size={16} className="qa-ok" aria-hidden />{f}</li>)}</ul>
      {action}
    </article>
  );
}
