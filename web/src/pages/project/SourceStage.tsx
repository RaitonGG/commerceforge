import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ArrowRight, Star, Truck, ExternalLink, RefreshCw, Save, Info } from 'lucide-react';
import { get, post, put, waitJob } from '../../lib/api';
import { Button, Badge, SampleBadge, Notice, Empty, MoneyInput, PctInput, JobProgress, Skeleton, Prov, useErrorToast, useToast, Status } from '../../components/ui';
import { money, pctBps, num } from '../../lib/format';
import { StageIntro } from './ProjectPage';

type Inputs = Record<string, any>;
const MATCH_TONE = { exact: 'success', likely: 'info', similar: 'warning', weak: 'error' } as const;

export default function SourceStage({ project: p }: { project: any }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const onError = useErrorToast();
  const src = useQuery({ queryKey: ['source', p.id], queryFn: () => get(`/api/projects/${p.id}/source`) });
  const providers = useQuery({ queryKey: ['supplier-providers'], queryFn: () => get<any[]>('/api/source/providers') });
  const [provider, setProvider] = useState(p.isSample ? 'sample' : '');
  const [query, setQuery] = useState(p.product?.name ?? '');
  const [jobState, setJobState] = useState<any>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['source', p.id] }); qc.invalidateQueries({ queryKey: ['project', p.id] }); };
  const usable = (providers.data ?? []).filter(x => p.isSample ? x.id === 'sample' : x.id !== 'sample');
  const chosen = provider || usable.find(x => x.connected)?.id || usable[0]?.id;
  const search = useMutation({
    mutationFn: async () => { const { jobId } = await post(`/api/projects/${p.id}/source/search`, { provider: chosen, query }); return waitJob(jobId, setJobState); },
    onSuccess: (j) => { refresh(); if (j.status === 'failed') onError(new Error(j.error ?? 'Search failed')); else toast({ text: `Matched ${j.result?.offers ?? 0} offers` }); },
    onError,
  });
  const select = useMutation({ mutationFn: (body: any) => put(`/api/projects/${p.id}/source/selection`, body), onSuccess: refresh, onError });
  const autoSearched = useMemo(() => ({ done: false, picked: false }), [p.id]);
  useEffect(() => {
    // The sample project searches on first visit so the flow never stops on an empty table.
    if (p.isSample && src.data && src.data.offers.length === 0 && !autoSearched.done && p.product) { autoSearched.done = true; search.mutate(); }
  }, [src.data, p.isSample]);
  // ...and picks the best-ranked offer as primary so the break-even ROAS shows at once. The user can change it.
  useEffect(() => {
    const offers = src.data?.offers ?? [];
    if (p.isSample && offers.length > 0 && !offers.some((o: any) => o.role === 'primary') && !select.isPending && !autoSearched.picked) { autoSearched.picked = true;
      // Best-ranked offer whose landed cost is known and whose match is at least "likely".
      const usable = offers.filter((o: any) => o.landedCents !== null && o.match?.confidence >= 0.65);
      const first = usable[0] ?? offers[0];
      select.mutate({ primaryOfferId: first.id, backupOfferId: usable.find((o: any) => o.id !== first.id)?.id ?? null }); }
  }, [src.data, p.isSample]);

  if (!p.product) return <div className="card"><Empty title="Choose a product first" action={<Button variant="filled" onClick={() => nav(`/projects/${p.id}/discover`)}>Go to Discover</Button>}>Supplier matching starts from the product you pick in Discover.</Empty></div>;
  const d = src.data;
  const stage = p.stages.find((s: any) => s.id === 'source');
  const primary = d?.offers.find((o: any) => o.role === 'primary');
  return (
    <div>
      <StageIntro title="Source" text={`Supplier offers matched against “${p.product.name}”. Ranking uses match, landed cost, delivery and ratings only — never affiliate status.`} stale={stage.stale}
        actions={primary && d?.economics && !d.economics.result.missing.length ? <Button variant="filled" icon={<ArrowRight size={18} />} onClick={() => nav(`/projects/${p.id}/build`)}>Continue to Build</Button> : undefined} />
      <div className="split source-split">
        <div className="stack lg">
          <section className="card pad stack">
            <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
              <div className="field" style={{ width: 210 }}><label htmlFor="src-prov">Supplier source</label>
                <select id="src-prov" className="select" value={chosen} onChange={e => setProvider(e.target.value)} disabled={p.isSample}>{usable.map(x => <option key={x.id} value={x.id}>{x.name}{!x.connected ? ' (not connected)' : x.status === 'implemented_unverified' ? ' (unverified)' : ''}</option>)}</select></div>
              <div className="field grow" style={{ minWidth: 200 }}><label htmlFor="src-q">Search terms</label><input id="src-q" className="input" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && search.mutate()} /></div>
              <Button variant="tonal" icon={<Search size={18} />} loading={search.isPending} disabled={!usable.find(x => x.id === chosen)?.connected} onClick={() => search.mutate()}>Find suppliers</Button>
            </div>
            {!p.isSample && !usable.some(x => x.connected) && <Notice tone="info" title="No supplier source connected.">Connect CJdropshipping or AliExpress under Integrations. You can still enter cost and shipping by hand in the calculator.</Notice>}
            {search.isPending && <JobProgress job={jobState ?? { status: 'running', progress: 'Starting', error: null }} />}
          </section>

          {src.isLoading ? <Skeleton h={300} r={16} /> : d.offers.length === 0 ? (
            <div className="card"><Empty icon={<Truck size={28} />} title="No offers yet">Search a supplier source to compare offers for this product.</Empty></div>
          ) : (
            <section className="card table-wrap">
              <table className="table offers">
                <thead><tr><th>Offer</th><th>Match</th><th className="r col-detail">Unit cost</th><th className="r col-detail">Shipping</th><th className="r">Landed</th><th>Delivery</th><th className="sticky-end"><span className="sr-only">Choose</span></th></tr></thead>
                <tbody>
                  {d.offers.map((o: any, i: number) => (
                    <tr key={o.id} className={o.role === 'primary' ? 'selected' : ''}>
                      <td style={{ minWidth: 230 }}>
                        <div className="row" style={{ gap: 12 }}>
                          <span className="thumb">{o.offer.imageUrl && <img src={o.offer.imageUrl} alt="" />}</span>
                          <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                            <span className="row" style={{ gap: 6 }}><span className="muted num small">#{i + 1}</span><b className="clamp2" style={{ maxWidth: 230 }}>{o.offer.title}</b></span>
                            <span className="small muted row wrap" style={{ gap: 6 }}>{o.offer.supplierName ?? 'Supplier not named'}{o.offer.rating !== null && <span className="row" style={{ gap: 3 }}><Star size={12} aria-hidden />{o.offer.rating.toFixed(1)} ({num(o.offer.reviews)})</span>}{o.isSample && !p.isSample && <SampleBadge />}
                              {o.link?.url && !o.isSample && <a href={o.link.url} target="_blank" rel="noreferrer noopener sponsored" className="row" style={{ gap: 2 }}>Open <ExternalLink size={12} /></a>}
                              {o.link?.affiliate && <Badge tone="outline" title={o.link.disclosure}>Affiliate link</Badge>}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Match"><span title={[...o.match.evidence, ...o.match.conflicts].join(' · ')}><Badge tone={MATCH_TONE[o.match.kind as keyof typeof MATCH_TONE]}>{o.match.kind} · {Math.round(o.match.confidence * 100)}%</Badge></span></td>
                      <td className="r num col-detail" data-label="Unit cost">{money(o.offer.priceCents, o.offer.currency ?? p.currency)}</td>
                      <td className="r num col-detail" data-label="Shipping">{o.offer.shippingCents === null ? <span className="muted" title="The supplier did not provide shipping for this destination">Not provided</span> : money(o.offer.shippingCents, o.offer.currency ?? p.currency)}</td>
                      <td className="r num" data-label="Landed" title={o.landedCents === null ? undefined : `Unit ${money(o.offer.priceCents, o.offer.currency ?? p.currency)} + shipping ${o.offer.shippingCents === null ? 'not provided' : money(o.offer.shippingCents, o.offer.currency ?? p.currency)}`}><b>{o.landedCents === null ? <span className="muted">—</span> : money(o.landedCents, o.offer.currency ?? p.currency)}</b></td>
                      <td className="small nowrap" data-label="Delivery">{o.offer.deliveryDays ? `${o.offer.deliveryDays.min}–${o.offer.deliveryDays.max} days` : <span className="muted">Not provided</span>}</td>
                      <td className="sticky-end actions-cell">
                        {o.role === 'primary' ? <Badge tone="primary">Primary</Badge> : o.role === 'backup' ? <div className="row"><Badge>Backup</Badge><Button size="sm" variant="text" onClick={() => select.mutate({ primaryOfferId: o.id, backupOfferId: primary?.id ?? null })}>Make primary</Button></div> :
                          <div className="row"><Button size="sm" variant={primary ? 'outlined' : 'tonal'} aria-label={`Use offer ${i + 1} as primary supplier`} onClick={() => select.mutate({ primaryOfferId: o.id, backupOfferId: primary && primary.id !== o.id ? primary.id : null })}>Use</Button>{primary && <Button size="sm" variant="text" aria-label={`Use offer ${i + 1} as backup supplier`} onClick={() => select.mutate({ primaryOfferId: primary.id, backupOfferId: o.id })}>Backup</Button>}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {d.affiliateDisclosures.length > 0 && <div className="small muted" style={{ padding: '12px 16px', borderTop: '1px solid var(--outline-variant)' }}>{d.affiliateDisclosures.join(' ')}</div>}
            </section>
          )}
          {primary?.match.conflicts.length > 0 && <Notice tone="warning" title="Check this match.">{primary.match.conflicts.join(' ')}</Notice>}
        </div>
        <aside><EconomicsPanel p={p} data={d} onSaved={refresh} /></aside>
      </div>
    </div>
  );
}

function EconomicsPanel({ p, data, onSaved }: { p: any; data: any; onSaved: () => void }) {
  const saved: Inputs | null = data?.economics?.inputs ?? null;
  const [inputs, setInputs] = useState<Inputs | null>(saved);
  const [preview, setPreview] = useState<any>(data?.economics ?? null);
  const onError = useErrorToast();
  const toast = useToast();
  useEffect(() => { setInputs(saved); setPreview(data?.economics ?? null); }, [JSON.stringify(saved)]);
  useEffect(() => {
    if (!inputs) return;
    const t = setTimeout(() => { post('/api/economics/preview', inputs).then(setPreview).catch(() => {}); }, 120);
    return () => clearTimeout(t);
  }, [JSON.stringify(inputs)]);
  const save = useMutation({ mutationFn: () => put(`/api/projects/${p.id}/source/economics`, inputs), onSuccess: () => { onSaved(); toast({ text: 'Economics saved' }); }, onError });
  const reapply = useMutation({ mutationFn: () => post(`/api/projects/${p.id}/source/economics/refresh`), onSuccess: onSaved, onError });
  const start = () => setInputs({ currency: p.currency, priceCents: null, productCostCents: null, shippingCents: null, packagingCents: 0, paymentFeeBps: 290, paymentFixedCents: 30, platformFeeBps: 0, dutiesBps: 0, refundAllowanceBps: 300, otherCents: 0, assumedCpaCents: null, confirmed: {} });
  if (!inputs) return (
    <section className="card"><div className="card-head"><h3>Unit economics</h3></div><Empty title="Pick a supplier" action={<Button size="sm" variant="text" onClick={start}>Enter numbers by hand</Button>}>Choosing a primary supplier fills cost and shipping. Everything else stays editable.</Empty></section>
  );
  const r = preview?.result;
  const cur = inputs.currency ?? p.currency;
  const set = (k: string) => (v: number | null) => setInputs(x => ({ ...x!, [k]: v, confirmed: { ...(x!.confirmed ?? {}), [k]: true } }));
  const dirty = JSON.stringify(inputs) !== JSON.stringify(saved);
  const est = (k: string) => !inputs.confirmed?.[k];
  const tag = (k: string) => <Prov m={{ provenance: inputs[k] === null ? 'unavailable' : est(k) ? 'estimated' : 'provider', source: est(k) ? undefined : k === 'productCostCents' || k === 'shippingCents' ? 'Supplier listing or your input' : 'Your input', method: est(k) ? 'Default assumption — edit to confirm' : undefined }} label={!est(k) && inputs[k] !== null ? 'Your input' : undefined} />;
  return (
    <section className="card" style={{ position: 'sticky', top: 16 }}>
      <div className="card-head"><h3>Unit economics</h3>{data?.economics?.stale && <Badge tone="warning">Supplier changed</Badge>}</div>
      <div className="card-body stack lg">
        <div className="grid c2 keep2" style={{ gap: 12 }}>
          {est('priceCents') && inputs.priceCents !== null && <div className="notice warning small" style={{ gridColumn: '1 / -1' }}>These results use a suggested selling price ({money(inputs.priceCents, cur)}, about 3× landed cost) and assumed fees. Enter your own price to make them yours.</div>}
          <BigNumber label={est('priceCents') ? 'Break-even ROAS (assumed price)' : 'Break-even ROAS'} value={r?.breakEvenRoas === null || r?.breakEvenRoas === undefined ? null : `${r.breakEvenRoas.toFixed(2)}×`} hint="Price ÷ contribution per order" />
          <BigNumber label="Break-even CPA" value={r?.breakEvenCpaCents === null || r?.breakEvenCpaCents === undefined ? null : money(r.breakEvenCpaCents, cur)} hint="Most you can pay per sale" />
          <BigNumber label="Contribution" value={r?.contributionCents === null || r?.contributionCents === undefined ? null : money(r.contributionCents, cur)} hint={r?.contributionMarginBps !== null && r?.contributionMarginBps !== undefined ? `${pctBps(r.contributionMarginBps)} margin before ads` : 'Before advertising'} negative={(r?.contributionCents ?? 0) < 0} />
          <BigNumber label="After ads (estimate)" value={r?.afterAdsCents === null || r?.afterAdsCents === undefined ? null : money(r.afterAdsCents, cur)} hint="Uses the assumed CPA below" negative={(r?.afterAdsCents ?? 0) < 0} />
        </div>
        {(() => { const po = data?.offers?.find((o: any) => o.role === 'primary')?.offer; return po && po.currency && po.currency !== cur ? <Notice tone="info" title={`Supplier prices are in ${po.currency}.`}>The listing says {money(po.priceCents, po.currency)} plus {po.shippingCents === null ? 'unknown shipping' : `${money(po.shippingCents, po.currency)} shipping`}. Enter cost and shipping in {cur} at the rate your card is charged; no exchange rate is assumed.</Notice> : null; })()}
        {r?.missing?.length > 0 && <Notice tone="warning" title="Needs input:">{r.missing.map((m: string) => LABEL[m] ?? m).join(', ')}. Results stay blank until every cost is known.</Notice>}
        {data?.economics?.stale && <Notice tone="warning" action={<Button size="sm" variant="text" loading={reapply.isPending} icon={<RefreshCw size={14} />} onClick={() => reapply.mutate()}>Use new supplier</Button>}>These numbers were saved for a different supplier choice.</Notice>}
        <div className="grid c2" style={{ gap: 12 }}>
          <div><MoneyInput label="Selling price" currency={cur} value={inputs.priceCents} onChange={set('priceCents')} />{tag('priceCents')}</div>
          <div><MoneyInput label="Assumed CPA" currency={cur} value={inputs.assumedCpaCents} onChange={set('assumedCpaCents')} />{tag('assumedCpaCents')}</div>
          <div><MoneyInput label="Product cost" currency={cur} value={inputs.productCostCents} onChange={set('productCostCents')} />{tag('productCostCents')}</div>
          <div><MoneyInput label="Shipping" currency={cur} value={inputs.shippingCents} onChange={set('shippingCents')} />{tag('shippingCents')}</div>
          <div><PctInput label="Payment fee" value={inputs.paymentFeeBps} onChange={set('paymentFeeBps')} />{tag('paymentFeeBps')}</div>
          <div><MoneyInput label="Fixed fee per order" currency={cur} value={inputs.paymentFixedCents} onChange={set('paymentFixedCents')} />{tag('paymentFixedCents')}</div>
          <div><PctInput label="Refund allowance" value={inputs.refundAllowanceBps} onChange={set('refundAllowanceBps')} />{tag('refundAllowanceBps')}</div>
          <div><PctInput label="Platform fee" value={inputs.platformFeeBps} onChange={set('platformFeeBps')} />{tag('platformFeeBps')}</div>
          <div><PctInput label="Duties and taxes" value={inputs.dutiesBps} onChange={set('dutiesBps')} />{tag('dutiesBps')}</div>
          <div><MoneyInput label="Packaging" currency={cur} value={inputs.packagingCents} onChange={set('packagingCents')} />{tag('packagingCents')}</div>
        </div>
        {r?.costBreakdown && (
          <details>
            <summary style={{ cursor: 'pointer', font: 'var(--t-label-l)' }}>Cost per order</summary>
            <table className="table" style={{ marginTop: 8 }}><tbody>
              {r.costBreakdown.map((c: any) => <tr key={c.key}><td>{c.label}</td><td className="r num">{c.cents === null ? <span className="muted">Needs input</span> : money(c.cents, cur)}</td></tr>)}
              <tr><td><b>Total before ads</b></td><td className="r num"><b>{money(r.variableCostCents, cur)}</b></td></tr>
            </tbody></table>
          </details>
        )}
        {preview?.sensitivity && <Sensitivity s={preview.sensitivity} cur={cur} />}
        <div className="row small muted top" style={{ gap: 6 }}><Info size={14} style={{ marginTop: 2 }} aria-hidden /><span>Exact integer-cent arithmetic. Fields marked “Estimate” are starting assumptions (payment fee 2.9% + 0.30, refunds 3%, no duties, packaging, platform fee or other costs), so margin and break-even include them until you enter your own figures. CPA is never assumed.</span></div>
        <Button variant="filled" icon={<Save size={18} />} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>{dirty ? 'Save economics' : 'Saved'}</Button>
      </div>
    </section>
  );
}

const LABEL: Record<string, string> = { priceCents: 'Selling price', productCostCents: 'Product cost', shippingCents: 'Shipping', packagingCents: 'Packaging', paymentFeeBps: 'Payment fee', paymentFixedCents: 'Fixed fee', platformFeeBps: 'Platform fee', dutiesBps: 'Duties', refundAllowanceBps: 'Refunds', otherCents: 'Other costs' };

function BigNumber({ label, value, hint, negative }: { label: string; value: string | null; hint: string; negative?: boolean }) {
  return (
    <div className="card flat" style={{ padding: 14 }} aria-live="polite">
      <div className="small muted">{label}</div>
      <div className="num" style={{ font: 'var(--t-title-l)', letterSpacing: '-0.01em', color: value === null ? 'var(--muted)' : negative ? 'var(--error)' : undefined }}>{value ?? 'Needs input'}</div>
      <div className="small muted">{hint}</div>
    </div>
  );
}

function Sensitivity({ s, cur }: { s: any; cur: string }) {
  return (
    <details>
      <summary style={{ cursor: 'pointer', font: 'var(--t-label-l)' }}>Profit after ads: price × CPA</summary>
      <div className="table-wrap" style={{ marginTop: 8 }}>
        <table className="table small">
          <thead><tr><th>Price \ CPA</th>{s.rows[0].cells.map((c: any) => <th key={c.cpaDelta} className="r">{money(c.cpaCents, cur, { whole: true })}</th>)}</tr></thead>
          <tbody>{s.rows.map((r: any) => <tr key={r.priceDelta}><td className="num"><b>{money(r.priceCents, cur)}</b></td>{r.cells.map((c: any) => <td key={c.cpaDelta} className="r num" style={{ color: c.afterAdsCents === null ? 'var(--muted)' : c.afterAdsCents < 0 ? 'var(--error)' : 'var(--success)' }}>{c.afterAdsCents === null ? '—' : money(c.afterAdsCents, cur, { whole: true })}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
