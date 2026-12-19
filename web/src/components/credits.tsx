import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, CreditCard } from 'lucide-react';
import { get, post } from '../lib/api';
import { money, ago } from '../lib/format';
import { Button, Dialog, Notice, TextField, Meter, useErrorToast } from './ui';
import { useSession } from '../lib/session';

export interface Credits {
  enforced: boolean; available: boolean; currency: 'EUR';
  monthlyMicro: number; topupMicro: number; totalMicro: number; monthlyAllowanceMicro: number;
  resetsAt: string | null; zeroAlert: boolean; packsCents: number[]; minCents: number; maxCents: number;
  models: { id: string; name: string; blurb: string }[];
  checkoutAvailable: boolean;
  ledger: { kind: string; monthly_delta: number; topup_delta: number; note: string | null; at: string }[];
}

/** Euros from micro-euros, rounded down to the cent so a balance is never overstated. */
export const euros = (micro: number) => money(Math.floor(micro / 10_000), 'EUR');

export const CREDITS_OUT_EVENT = 'cf:credits-out';

export function useCredits() {
  return useQuery({ queryKey: ['credits'], queryFn: () => get<Credits>('/api/credits'), refetchInterval: 60_000, refetchOnWindowFocus: true, staleTime: 10_000 });
}

/** Pack buttons and a custom amount. Opens Stripe Checkout in euros. */
export function BuyCredits({ c, compact }: { c: Credits; compact?: boolean }) {
  const { me } = useSession();
  const onError = useErrorToast();
  const [custom, setCustom] = useState('');
  const buy = useMutation({ mutationFn: (amountCents: number) => post<{ url: string }>('/api/credits/topup', { amountCents }), onSuccess: r => { window.location.href = r.url; }, onError });
  const canBuy = me.user?.role === 'owner' || me.user?.role === 'admin';
  if (!canBuy) return <p className="small muted" style={{ margin: 0 }}>Ask the workspace owner or an admin to add credits.</p>;
  if (!c.checkoutAvailable) return <Notice tone="neutral">Payments are not set up on this server yet, so credits can't be bought right now.</Notice>;
  const customCents = Math.round(Number(custom.replace(',', '.')) * 100);
  const customOk = Number.isInteger(customCents) && customCents >= c.minCents && customCents <= c.maxCents;
  return (
    <div className="stack sm">
      <div className="row wrap" style={{ gap: 8 }}>
        {c.packsCents.map((p, i) => (
          <Button key={p} variant={i === 0 ? 'filled' : 'tonal'} icon={<CreditCard size={16} />} loading={buy.isPending && buy.variables === p} onClick={() => buy.mutate(p)}>
            Add {money(p, 'EUR').replace(/[.,]00$/, '')}
          </Button>
        ))}
      </div>
      {!compact && (
        <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div style={{ width: 160 }}><TextField label="Other amount (€)" inputMode="decimal" value={custom} onChange={e => setCustom(e.target.value)} placeholder="15" /></div>
          <Button variant="outlined" disabled={!customOk} loading={buy.isPending && buy.variables === customCents} onClick={() => buy.mutate(customCents)}>Add</Button>
        </div>
      )}
      <span className="small muted">Paid securely with Stripe. Credits you buy never expire and are used after your monthly credits.</span>
    </div>
  );
}

/** The Settings page section. */
export function CreditsPanel() {
  const q = useCredits();
  const qc = useQueryClient();
  const params = new URLSearchParams(window.location.search);
  const topup = params.get('topup');
  useEffect(() => { if (topup === 'success') { const t = setTimeout(() => qc.invalidateQueries({ queryKey: ['credits'] }), 2500); return () => clearTimeout(t); } }, [topup, qc]);
  if (!q.data) return null;
  const c = q.data;
  return (
    <div className="stack lg">
      {topup === 'success' && <Notice tone="success" title="Payment received.">Your credits appear here within a few seconds.</Notice>}
      {topup === 'cancel' && <Notice tone="neutral">Payment cancelled. Nothing was charged.</Notice>}
      <section className="card">
        <div className="card-head"><h3><Sparkles size={16} style={{ verticalAlign: '-3px' }} /> AI credits</h3><b className="num" style={{ font: 'var(--t-title-l)' }}>{euros(c.totalMicro)}</b></div>
        <div className="card-body stack lg">
          <div className="stack sm">
            <div className="row between small"><span>Monthly credits</span><b className="num">{euros(c.monthlyMicro)} <span className="muted">of {euros(c.monthlyAllowanceMicro)}</span></b></div>
            {c.monthlyAllowanceMicro > 0 && <Meter label="Monthly credits left" value={c.monthlyMicro} max={c.monthlyAllowanceMicro} />}
            <span className="small muted">Included with your plan. {c.resetsAt ? `Reset on ${new Date(c.resetsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, your next billing date` : 'Reset on each billing date'}; unused monthly credits don't carry over.</span>
          </div>
          <div className="row between small"><span>Credits you bought</span><b className="num">{euros(c.topupMicro)}</b></div>
          <span className="small muted">Credits you buy never expire. Monthly credits are always used first.</span>
          <BuyCredits c={c} />
        </div>
      </section>
      {c.ledger.length > 0 && (
        <section className="card"><div className="card-head"><h3>Recent credit activity</h3></div>
          <div className="card-body"><table className="table"><thead><tr><th>What</th><th>When</th><th className="num">Amount</th></tr></thead><tbody>
            {c.ledger.map((l, i) => { const d = l.monthly_delta + l.topup_delta; return (
              <tr key={i}><td>{l.kind === 'usage' ? `AI ${l.note?.split(' · ')[0] ?? 'use'}` : l.kind === 'topup' ? 'Credits bought' : l.kind === 'monthly_end' ? 'Plan ended' : 'Monthly credits reset'}</td><td className="muted">{ago(l.at)}</td><td className="num">{d >= 0 ? '+' : '−'}{euros(Math.abs(d)).replace(/^-/, '')}</td></tr>
            ); })}
          </tbody></table></div>
        </section>
      )}
    </div>
  );
}

/**
 * Shown each time the balance reaches zero, on any page. Closing it is
 * remembered until the next time credits run out.
 */
export function CreditsPrompt() {
  const q = useCredits();
  const qc = useQueryClient();
  useEffect(() => {
    const h = () => qc.invalidateQueries({ queryKey: ['credits'] });
    window.addEventListener(CREDITS_OUT_EVENT, h);
    return () => window.removeEventListener(CREDITS_OUT_EVENT, h);
  }, [qc]);
  const dismiss = useMutation({ mutationFn: () => post('/api/credits/alert/dismiss'), onSuccess: () => qc.invalidateQueries({ queryKey: ['credits'] }) });
  const c = q.data;
  if (!c?.enforced || !c.zeroAlert) return null;
  return (
    <Dialog title="You're out of AI credits" onClose={() => dismiss.mutate()} actions={<Button variant="text" onClick={() => dismiss.mutate()}>Not now</Button>}>
      <div className="stack">
        <p style={{ margin: 0 }}>Add credits to keep writing stores and ads with CommerceForge AI. Until then, drafts use the built-in templates.</p>
        {c.resetsAt && <p className="small muted" style={{ margin: 0 }}>Your monthly credits reset on {new Date(c.resetsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, your next billing date.</p>}
        <BuyCredits c={c} compact />
      </div>
    </Dialog>
  );
}
