import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldCheck, Rocket, Pause, Play, RefreshCw, Copy, Trash2, Lock, AlertTriangle, Megaphone } from 'lucide-react';
import { get, post, put, del, ApiError } from '../../lib/api';
import { Button, Badge, Notice, Empty, Status, Skeleton, Metric, TextField, MoneyInput, Dialog, useErrorToast, useToast, JobProgress } from '../../components/ui';
import { money, newKey, date } from '../../lib/format';
import { StageIntro } from './ProjectPage';

const COUNTRIES = ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'IE', 'PL', 'BE', 'AT', 'DK', 'NO', 'FI'];

export default function LaunchStage({ project: p }: { project: any }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const onError = useErrorToast();
  const q = useQuery({ queryKey: ['launch', p.id], queryFn: () => get(`/api/projects/${p.id}/launch`), refetchInterval: (x) => (x.state.data as any)?.campaigns?.some((c: any) => c.status === 'publishing') ? 1500 : false });
  const [selected, setSelected] = useState<string | null>(null);
  const [authView, setAuthView] = useState<any>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['launch', p.id] }); qc.invalidateQueries({ queryKey: ['project', p.id] }); };
  const create = useMutation({ mutationFn: (platform: string) => post(`/api/projects/${p.id}/campaigns`, { platform }), onSuccess: (c: any) => { refresh(); setSelected(c.id); }, onError });
  const stage = p.stages.find((s: any) => s.id === 'launch');
  const [autoRan, setAutoRan] = useState(false);
  useEffect(() => { if (p.isSample && q.data && q.data.creatives.length > 0 && q.data.campaigns.length === 0 && !autoRan) { setAutoRan(true); create.mutate('meta'); } }, [q.data, p.isSample, autoRan]);
  if (q.isLoading) return <Skeleton h={480} r={16} />;
  const d = q.data;
  const current = d.campaigns.find((c: any) => c.id === selected) ?? d.campaigns[d.campaigns.length - 1];
  return (
    <div>
      <StageIntro title="Launch" text="Campaign drafts prefilled from your approved creatives, store and economics. Nothing is published, and no money is spent, until you authorize the exact maximum spend." stale={stage.stale}
        actions={d.creatives.length > 0 && <><Button variant="outlined" icon={<Plus size={18} />} loading={create.isPending && create.variables === 'tiktok'} onClick={() => create.mutate('tiktok')}>TikTok campaign</Button><Button variant="filled" icon={<Plus size={18} />} loading={create.isPending && create.variables === 'meta'} onClick={() => create.mutate('meta')}>Meta campaign</Button></>} />
      {!d.liveAllowed && !d.isSample && <div style={{ marginBottom: 16 }}><Notice tone="info" title="Live publishing is off on this server.">It is off in development and tests. To publish for real, run the server with <span className="mono">NODE_ENV=production</span> (the Docker image does) or set <span className="mono">ALLOW_LIVE_PUBLISH=true</span>.</Notice></div>}
      {d.creatives.length > 0 && <CarriedOver p={p} />}
      {d.creatives.length === 0 ? (
        <div className="card"><Empty icon={<Megaphone size={28} />} title="Approve a creative first" action={<Button variant="filled" onClick={() => nav(`/projects/${p.id}/create`)}>Go to Create</Button>}>Campaigns use approved creatives only.</Empty></div>
      ) : d.campaigns.length === 0 ? (
        <div className="card"><Empty icon={<Megaphone size={28} />} title="No campaign drafts" action={<div className="row"><Button variant="filled" onClick={() => create.mutate('meta')}>Draft a Meta campaign</Button><Button variant="outlined" onClick={() => create.mutate('tiktok')}>Draft a TikTok campaign</Button></div>}>The draft starts with your approved creatives, copy, store link and a small test budget.</Empty></div>
      ) : (
        <>
          {d.campaigns.length > 1 && (
            <div className="tabs" role="tablist">{d.campaigns.map((c: any) => <button key={c.id} role="tab" aria-selected={current.id === c.id} onClick={() => setSelected(c.id)}>{c.config.name}<Status value={c.status} /></button>)}</div>
          )}
          <CampaignView key={current.id + current.configHash + current.status} c={current} d={d} onChanged={refresh} onReview={setAuthView} />
        </>
      )}
      {authView && <AuthorizeDialog c={{ ...authView, isSample: d.isSample, objectiveLabel: d.objectives[authView.config.platform]?.find((o: any) => o.id === authView.config.objective)?.label ?? authView.config.objective }} onClose={() => setAuthView(null)} onDone={refresh} />}
    </div>
  );
}

function CampaignView({ c, d, onChanged, onReview }: { c: any; d: any; onChanged: () => void; onReview: (v: any) => void }) {
  const [x, setX] = useState<any>(c.config);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const toast = useToast();
  const onError = useErrorToast();
  const live = ['publishing', 'published', 'paused'].includes(c.status);
  const dirty = JSON.stringify(x) !== JSON.stringify(c.config);
  const cur = c.config.currency;
  const save = useMutation({ mutationFn: () => put(`/api/campaigns/${c.id}`, x), onSuccess: (r: any) => { onChanged(); if (c.authorization && !r.authorization) toast({ text: 'Saved. The spend authorization was removed because the campaign changed.' }); }, onError });
  const validate = useMutation({ mutationFn: async () => { if (dirty) await put(`/api/campaigns/${c.id}`, x); return post(`/api/campaigns/${c.id}/validate`); }, onSuccess: (r: any) => { onReview(r); onChanged(); }, onError: (e) => { onChanged(); onError(e); } });
  const revoke = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/revoke`), onSuccess: onChanged, onError });
  const [key, setKey] = useState(() => newKey());
  const publish = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/publish`, { key }), onSuccess: () => { onChanged(); toast({ text: 'Publishing started' }); }, onError: (e) => { onChanged(); onError(e); } });
  useEffect(() => { if (c.status === 'failed') setKey(newKey()); }, [c.status]);
  const checked = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/publications/${c.needsCheck}/checked`, { confirm: true }), onSuccess: onChanged, onError });
  const pause = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/pause`), onSuccess: onChanged, onError });
  const resume = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/resume`), onSuccess: onChanged, onError });
  const sync = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/metrics/sync`), onSuccess: onChanged, onError });
  const dup = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/duplicate`), onSuccess: onChanged, onError });
  const remove = useMutation({ mutationFn: () => del(`/api/campaigns/${c.id}`), onSuccess: onChanged, onError });
  const set = (k: string, v: any) => setX((o: any) => ({ ...o, [k]: v }));
  const days = (() => { const a = Date.parse(`${x.startDate}T00:00:00Z`), b = Date.parse(`${x.endDate}T00:00:00Z`); return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 86400000 + 1 : null; })();
  const maxSpend = days && x.dailyBudgetCents ? x.dailyBudgetCents * days : null;
  const rehearsed = useRehearsed(c.id) && !!d.isSample;
  const fieldIssue = (f: string) => c.issues.find((i: any) => i.field === f)?.message;
  const metrics = c.metrics?.values ?? d.emptyMetrics;

  return (
    <div className="split launch">
      <div className="stack lg">
        {c.stale && <Notice tone="warning" title="Earlier stages changed.">The supplier, price, store link or an approved creative changed since this draft was reviewed. Check the fields below, then use Review and authorize: reviewing takes in the current state, and any earlier authorization no longer applies.</Notice>}
        {live && (
          <section className="card">
            <div className="card-head"><h3>Performance</h3><div className="row"><span className="small muted">{c.metrics ? `Synced ${new Date(c.metrics.fetchedAt).toLocaleString()}` : 'Not synced yet'}</span><Button size="sm" variant="text" icon={<RefreshCw size={14} />} loading={sync.isPending} onClick={() => sync.mutate()}>Sync</Button></div></div>
            <div className="card-body grid c4">
              <Metric label="Spend" m={metrics.spend} kind="money" currency={cur} />
              <Metric label="Impressions" m={metrics.impressions} />
              <Metric label="Clicks" m={metrics.clicks} />
              <Metric label="CTR" m={metrics.ctr} kind="pct" />
              <Metric label="CPC" m={metrics.cpc} kind="money" currency={cur} />
              <Metric label="Purchases" m={metrics.conversions} />
              <Metric label="CPA" m={metrics.cpa} kind="money" currency={cur} />
              <Metric label="ROAS" m={metrics.roas} kind="ratio" />
            </div>
          </section>
        )}
        <fieldset className="card" disabled={live} style={{ margin: 0, padding: 0, minWidth: 0 }}>
          <div className="card-head"><h3>{c.config.platform === 'meta' ? 'Meta' : 'TikTok'} campaign</h3>{live && <span className="row small muted"><Lock size={14} />Live campaigns are edited through budget changes only</span>}</div>
          <div className="card-body stack lg">
            <div className="grid c2">
              <TextField label="Campaign name" value={x.name} maxLength={200} onChange={e => set('name', e.target.value)} error={fieldIssue('name')} />
              <div className="field"><label htmlFor="cp-obj">Objective</label><select id="cp-obj" className="select" value={x.objective} onChange={e => set('objective', e.target.value)}>{d.objectives[x.platform].map((o: any) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></div>
            </div>
            <TextField label="Destination URL" value={x.destinationUrl} placeholder="https://your-store.com/products/…" onChange={e => set('destinationUrl', e.target.value)} error={fieldIssue('destinationUrl')} hint={!d.destination ? 'Push the store to Shopify in Build, or paste your live product URL.' : undefined} />
            <div className="field">
              <span className="label" style={{ font: 'var(--t-label-l)' }}>Creatives</span>
              <div className="grid auto-s" style={{ gap: 8 }}>
                {d.creatives.map((cr: any) => {
                  const on = x.creativeIds.includes(cr.id);
                  return <label key={cr.id} className="card flat check" style={{ padding: 12, border: on ? '1px solid var(--primary)' : '1px solid transparent' }}><input type="checkbox" checked={on} onChange={() => set('creativeIds', on ? x.creativeIds.filter((i: string) => i !== cr.id) : [...x.creativeIds, cr.id])} /><span className="stack" style={{ gap: 2 }}><b className="small">{cr.title}</b><span className="small muted">{cr.aspect} · v{cr.version}{cr.videoAssetId ? ' · video rendered' : ' · no video yet'}</span></span></label>;
                })}
              </div>
              {fieldIssue('creativeIds') && <span className="err">{fieldIssue('creativeIds')}</span>}
            </div>
            <div className="field"><label htmlFor="cp-pt">Primary text</label><textarea id="cp-pt" className="textarea" rows={3} maxLength={2200} value={x.primaryText} onChange={e => set('primaryText', e.target.value)} /></div>
            <TextField label="Headline" value={x.headline} maxLength={100} onChange={e => set('headline', e.target.value)} error={fieldIssue('headline')} />
            <div className="field">
              <span className="label" style={{ font: 'var(--t-label-l)' }}>Countries</span>
              <div className="row wrap" style={{ gap: 6 }}>{COUNTRIES.map(k => <button key={k} type="button" className="chip" style={{ height: 28 }} aria-pressed={x.countries.includes(k)} onClick={() => set('countries', x.countries.includes(k) ? x.countries.filter((y: string) => y !== k) : [...x.countries, k])}>{k}</button>)}</div>
              {fieldIssue('countries') && <span className="err">{fieldIssue('countries')}</span>}
            </div>
            <div className="grid c3">
              <TextField label="Minimum age" type="number" min={18} max={65} value={x.ageMin} onChange={e => set('ageMin', Number(e.target.value))} />
              <TextField label="Maximum age" type="number" min={18} max={65} value={x.ageMax} onChange={e => set('ageMax', Number(e.target.value))} />
              <div className="field"><label htmlFor="cp-pl">Placements</label><select id="cp-pl" className="select" value={x.placements} onChange={e => set('placements', e.target.value)}><option value="automatic">Automatic</option><option value="feeds">Feeds</option><option value="stories_reels">Stories and Reels</option></select></div>
            </div>
            <div className="grid c3">
              <MoneyInput label="Daily budget" currency={cur} value={x.dailyBudgetCents} onChange={v => set('dailyBudgetCents', v ?? 0)} hint={`Platform minimum ${money(d.minDailyCents[x.platform], cur)}`} />
              <TextField label="Start date" type="date" value={x.startDate} onChange={e => set('startDate', e.target.value)} error={fieldIssue('startDate')} />
              <TextField label="End date" type="date" value={x.endDate} onChange={e => set('endDate', e.target.value)} error={fieldIssue('endDate')} hint={`Required, up to ${d.maxDays} days, so the maximum spend is bounded.`} />
            </div>
          </div>
        </fieldset>
        {!live && (
          <div className="row wrap between">
            <div className="row"><Button variant="text" icon={<Copy size={16} />} onClick={() => dup.mutate()}>Duplicate</Button><Button variant="text" icon={<Trash2 size={16} />} onClick={() => remove.mutate()}>Delete draft</Button></div>
            <Button variant="outlined" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save draft</Button>
          </div>
        )}
      </div>

      <aside className="stack" style={{ position: 'sticky', top: 16 }}>
        <section className="card">
          <div className="card-head"><h3>Spend</h3><Status value={c.status} /></div>
          <div className="card-body stack">
            <div className="stack sm">
              <span className="small muted">Maximum this campaign can spend, before platform taxes and fees</span>
              <span className="num" style={{ font: 'var(--t-headline)', letterSpacing: '-0.02em' }}>{maxSpend ? money(maxSpend, cur) : '—'}</span>
              <span className="small muted">{x.dailyBudgetCents ? money(x.dailyBudgetCents, cur) : '—'} per day × {days ?? '—'} days{days ? ` (${date(x.startDate)} – ${date(x.endDate)})` : ''}</span>
            </div>
            {c.authorization ? (
              <div className="notice success"><ShieldCheck size={18} aria-hidden /><div><b>Authorized</b><div className="small">{c.authorization.statement}</div><div className="small">{new Date(c.authorization.approvedAt).toLocaleString()}</div></div></div>
            ) : rehearsed ? (
              <div className="notice info"><ShieldCheck size={18} aria-hidden /><div><b>Rehearsed (sample)</b><div className="small">In a real project this step records your authorization for exactly {maxSpend ? money(maxSpend, cur) : 'this maximum'} and unlocks Publish. Sample campaigns never publish, so Publish stays off here. Start a project of your own to do this for real.</div></div></div>
            ) : (
              <div className="notice"><Lock size={18} aria-hidden /><div className="small">Not authorized. Publishing stays locked until you confirm this exact maximum.</div></div>
            )}
            {dirty && c.authorization && <Notice tone="warning">Saving these edits removes the authorization. You will review and authorize again.</Notice>}
            {c.status === 'publishing' && <JobProgress job={c.job ?? { status: 'running', progress: 'Publishing', error: null }} />}
            {c.needsCheck ? (
              <Notice tone="error" title="Check your ad account before anything else.">
                {c.publications.find((pb: any) => pb.key === c.needsCheck)?.error} {Object.keys(c.publications.find((pb: any) => pb.key === c.needsCheck)?.externalIds ?? {}).length > 0 && <>Objects created: <span className="mono">{Object.entries(c.publications.find((pb: any) => pb.key === c.needsCheck).externalIds).filter(([k]) => k !== 'note').map(([k, v]) => `${k} ${v}`).join(', ')}</span>. </>}
                Publishing again stays locked until you confirm the campaign is paused or deleted there.
                <div style={{ marginTop: 8 }}><Button variant="outlined" loading={checked.isPending} onClick={() => checked.mutate()}>I checked: nothing from this attempt is running</Button></div>
              </Notice>
            ) : c.status === 'failed' && c.publications.at(-1)?.error && <Notice tone="error" title="Publishing failed.">{c.publications.at(-1).error}{Object.keys(c.publications.at(-1).externalIds ?? {}).length > 0 && <> Created and left paused: <span className="mono">{Object.entries(c.publications.at(-1).externalIds).filter(([k]) => k !== 'note').map(([k, v]) => `${k} ${v}`).join(', ')}</span>.</>}</Notice>}

            {!live && !c.authorization && <Button variant="filled" size="lg" icon={<ShieldCheck size={18} />} loading={validate.isPending} onClick={() => validate.mutate()}>Review and authorize</Button>}
            {(c.status === 'authorized' || c.status === 'failed') && c.authorization && (
              <>
                <Button variant="filled" size="lg" icon={<Rocket size={18} />} disabled={!c.canPublish} loading={publish.isPending} onClick={() => publish.mutate()}>{c.status === 'failed' ? 'Retry publishing' : 'Publish campaign'}</Button>
                {c.authorizationExpiresAt && c.canPublish && <span className="small muted">Authorization valid until {new Date(c.authorizationExpiresAt).toLocaleString()}.</span>}
                {!c.canPublish && <span className="small muted">{d.isSample ? 'Sample projects never publish.' : c.needsCheck ? 'Waiting for your check of the ad account.' : !c.connected ? `Connect ${c.config.platform === 'meta' ? 'Meta Ads' : 'TikTok Ads'} under Integrations.` : !c.liveAllowed ? 'Live publishing is off on this server (set ALLOW_LIVE_PUBLISH=true or run with NODE_ENV=production).' : ''}</span>}
                <Button variant="text" onClick={() => revoke.mutate()}>Withdraw authorization</Button>
              </>
            )}
            {c.status === 'published' && <div className="row wrap"><Button variant="tonal" icon={<Pause size={16} />} loading={pause.isPending} onClick={() => pause.mutate()}>Pause</Button><Button variant="outlined" onClick={() => setBudgetOpen(true)}>Change budget</Button></div>}
            {c.status === 'paused' && <div className="row wrap"><Button variant="filled" icon={<Play size={16} />} loading={resume.isPending} onClick={() => resume.mutate()}>Resume</Button><Button variant="outlined" onClick={() => setBudgetOpen(true)}>Change budget</Button></div>}
          </div>
        </section>
        {c.issues.length > 0 && !live && <section className="card"><div className="card-head"><h3>To fix before authorizing</h3></div><div className="card-body"><ul className="checklist">{c.issues.map((i: any, k: number) => <li key={k}><AlertTriangle size={16} className="qa-warn" aria-hidden /><span className="small">{i.message}</span></li>)}</ul></div></section>}
        {c.publications.length > 0 && <section className="card"><div className="card-head"><h3>Publication record</h3></div><div className="list">{c.publications.map((pb: any) => <div key={pb.key} className="list-item small"><div className="grow"><div className="row"><Status value={pb.status} /><span className="mono muted ellipsis">{pb.key}</span></div><div className="muted">{new Date(pb.createdAt).toLocaleString()}{Object.keys(pb.externalIds).length ? ` · ${Object.keys(pb.externalIds).length} objects` : ''}</div></div></div>)}</div></section>}
      </aside>
      {budgetOpen && <BudgetDialog c={c} onClose={() => setBudgetOpen(false)} onDone={onChanged} />}
    </div>
  );
}

/** What the earlier stages put into this draft — the reason nothing had to be retyped. */
function CarriedOver({ p }: { p: any }) {
  const earlier = p.stages.filter((s: any) => s.id !== 'launch');
  return (
    <section className="carried" aria-label="Filled from earlier stages">
      <h3 className="section-title" style={{ margin: 0 }}>Already filled in from earlier stages</h3>
      <ol>
        {earlier.map((s: any) => (
          <li key={s.id}><Link to={`/projects/${p.id}/${s.id}`}><b>{s.label}</b><span className="muted">{s.summary ?? '—'}</span></Link></li>
        ))}
      </ol>
    </section>
  );
}

/** The sample's rehearsal leaves a visible mark for this browser session; nothing is stored on the server. */
const REHEARSED = 'cf-rehearsed:';
function markRehearsed(id: string) { try { sessionStorage.setItem(REHEARSED + id, '1'); } catch { /* private mode */ } window.dispatchEvent(new Event('cf-rehearsed')); }
function useRehearsed(id: string) {
  const read = () => { try { return sessionStorage.getItem(REHEARSED + id) === '1'; } catch { return false; } };
  const [v, setV] = useState(read);
  useEffect(() => { const f = () => setV(read()); window.addEventListener('cf-rehearsed', f); return () => window.removeEventListener('cf-rehearsed', f); }, [id]);
  return v;
}

function AuthorizeDialog({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cur = c.config.currency;
  const toast = useToast();
  const m = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/authorize`, { maxSpendCents: c.maxSpendCents, acknowledge: true }), onSuccess: () => { onDone(); onClose(); }, onError: (e: any) => setErr(e instanceof ApiError ? e.message : String(e)) });
  const tiktok = c.config.platform === 'tiktok';
  const rehearse = () => { markRehearsed(c.id); onClose(); toast({ text: 'Rehearsal done. Nothing was saved or sent.' }); };
  return (
    <Dialog title="Authorize advertising spend" onClose={onClose} wide
      actions={<>{!ack && <span className="small muted" style={{ alignSelf: 'center', marginRight: 'auto' }}>Tick the confirmation above to continue.</span>}<Button variant="text" onClick={onClose}>Not now</Button>{c.isSample
        ? <Button variant="filled" size="lg" icon={<ShieldCheck size={18} />} disabled={!ack} onClick={rehearse}>Rehearse authorizing {money(c.maxSpendCents, cur)}</Button>
        : <Button variant="filled" size="lg" icon={<ShieldCheck size={18} />} disabled={!ack} loading={m.isPending} onClick={() => m.mutate()}>Authorize {money(c.maxSpendCents, cur)} max spend</Button>}</>}>
      <div className="stack lg">
        {c.isSample && <Notice tone="warning" title="Sample project.">This is the same screen you will confirm for a real campaign. Here the button only rehearses it: nothing is saved, published or spent.</Notice>}
        {tiktok && <Notice tone="info" title="TikTok: no ad is created.">CommerceForge creates the campaign with a total budget of {money(c.maxSpendCents, cur)} and a disabled ad group. You add the video ad and enable the ad group in TikTok Ads Manager; nothing delivers until you do.</Notice>}
        <div className="authorize stack">
          <span className="small muted">You are authorizing up to</span>
          <span className="amount">{money(c.maxSpendCents, cur)}</span>
          <span className="small muted">Before any taxes or fees the ad platform adds.</span>
          <span className="muted">{money(c.config.dailyBudgetCents, cur)} per day for {c.days} days, {date(c.config.startDate)} to {date(c.config.endDate)}, on {c.config.platform === 'meta' ? 'Meta' : 'TikTok'}.</span>
        </div>
        <dl className="kv">
          <dt>Campaign</dt><dd>{c.config.name}</dd>
          <dt>Objective</dt><dd>{c.objectiveLabel}</dd>
          <dt>Countries</dt><dd>{c.config.countries.join(', ')}</dd>
          <dt>Ages</dt><dd>{c.config.ageMin}–{c.config.ageMax}</dd>
          <dt>Destination</dt><dd>{c.config.destinationUrl}</dd>
          <dt>Creatives</dt><dd>{tiktok ? 'Added by you in TikTok Ads Manager' : c.config.creativeIds.length}</dd>
          <dt>Currency</dt><dd>{cur}. Publishing needs an ad account billed in {cur}.</dd>
        </dl>
        <ul className="caveats">
          <li>{tiktok ? 'The campaign is created disabled with a total budget equal to this amount, then enabled. Its ad group stays disabled until you add an ad.' : 'Objects are created paused with a total budget equal to this amount, and the campaign is switched on last. A failure leaves them paused for you to review.'}</li>
          <li>This authorization is valid for 24 hours and only for this exact configuration.</li>
          <li>Any change to the campaign removes this authorization. Raising the budget later needs a new one.</li>
          <li>The ad platform bills your ad account directly. CommerceForge never charges ad spend.</li>
        </ul>
        <label className="check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /><span>I authorize CommerceForge to {tiktok ? 'set up this campaign' : 'publish this campaign'} and spend up to <b>{money(c.maxSpendCents, cur)}</b> from my ad account.</span></label>
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Dialog>
  );
}

function BudgetDialog({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const [daily, setDaily] = useState<number | null>(c.config.dailyBudgetCents);
  const [err, setErr] = useState<string | null>(null);
  const cur = c.config.currency;
  const newMax = daily ? daily * c.days : null;
  const needs = newMax !== null && (newMax > c.authorization.maxSpendCents || (daily ?? 0) > c.authorization.dailyBudgetCents);
  const [ack, setAck] = useState(false);
  const m = useMutation({ mutationFn: () => post(`/api/campaigns/${c.id}/budget`, { dailyBudgetCents: daily, confirmMaxSpendCents: needs ? newMax : undefined }), onSuccess: () => { onDone(); onClose(); }, onError: (e: any) => setErr(e.message) });
  return (
    <Dialog title="Change daily budget" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" disabled={!daily || (needs && !ack)} loading={m.isPending} onClick={() => m.mutate()}>{needs ? `Authorize ${money(newMax, cur)} and apply` : 'Apply'}</Button></>}>
      <div className="stack">
        <MoneyInput label="New daily budget" currency={cur} value={daily} onChange={setDaily} />
        <span className="small muted">New maximum: {money(newMax, cur)} · currently authorized: {money(c.authorization.maxSpendCents, cur)}</span>
        {needs && <><Notice tone="warning" title="This raises the maximum spend.">It needs a new authorization for the exact new maximum.</Notice><label className="check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /><span>I authorize spending up to <b>{money(newMax, cur)}</b>.</span></label></>}
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Dialog>
  );
}
