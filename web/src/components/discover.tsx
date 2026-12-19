import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TrendingUp, Store, Search, LayoutGrid, Rows3, Boxes, Star, ExternalLink, Play, Layers, Info, ArrowRight, Check, RefreshCw, SlidersHorizontal, ChevronDown, X } from 'lucide-react';
import { get, post, patch } from '../lib/api';
import { Button, Badge, SampleBadge, Metric, Drawer, Empty, Notice, Skeleton, Segmented, Status, Prov, useErrorToast, useToast, Meter, Dialog } from './ui';
import { compact, date } from '../lib/format';
import { TrendingBoard, TrendSummary, ResearchBar, StoresView, TrendPanel, QuickProfit, MomentumTag, Sparkline, applyResearch, NO_FILTER, type Trend, type ResearchFilter } from './research';

export interface Ad {
  id: string; provider: string; platform: string; advertiser: string | null; advertiserUrl: string | null; body: string | null; headline: string | null; cta: string | null;
  format: string | null; durationS: number | null; landingUrl: string | null; landingDomain: string | null; sourceUrl: string | null; media: { type: string; url: string; width?: number; height?: number }[];
  countries: string[]; languages: string[]; platformStart: string | null; platformEnd: string | null; active: boolean | null; platformRunDays: number | null;
  firstObserved: string; lastObserved: string; observedDays: number; metrics: Record<string, any>; isSample: boolean; favorite: boolean; groupId: string | null;
}

const PLATFORM = { meta: 'Meta', tiktok: 'TikTok' } as Record<string, string>;

export function AdCard({ ad, onOpen, selected, onToggle, hideSample }: { ad: Ad; onOpen: () => void; selected?: boolean; onToggle?: () => void; hideSample?: boolean }) {
  const m = ad.media[0];
  const vertical = m && m.height && m.width ? m.height > m.width : false;
  return (
    <article className="card hover-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', outline: selected ? '2px solid var(--primary)' : undefined }}>
      <button onClick={onOpen} style={{ all: 'unset', cursor: 'pointer', display: 'block' }} aria-label={`Open ad by ${ad.advertiser ?? 'unknown advertiser'}`}>
        <div className="media ratio-45" style={{ borderRadius: 0 }} data-orientation={vertical ? 'vertical' : 'square'}>
          {m ? <img src={m.url} alt="" loading="lazy" /> : <div className="muted" style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 16, textAlign: 'center' }}>Media not provided by this source</div>}
          <div className="overlay">{ad.isSample && !hideSample && <SampleBadge />}<Badge>{PLATFORM[ad.platform] ?? ad.platform}</Badge></div>
          <div className="overlay-r">{ad.format === 'video' && <Badge><Play size={10} aria-hidden />{ad.durationS ? `${ad.durationS}s` : 'Video'}</Badge>}</div>
        </div>
      </button>
      <div className="card-body stack sm" style={{ padding: 14, flex: 1 }}>
        <div className="row between"><b className="ellipsis">{ad.advertiser ?? 'Unknown advertiser'}</b>{ad.active === null ? null : <span className="row small muted"><span className={`dot ${ad.active ? 'live' : ''}`} />{ad.active ? 'Active' : 'Stopped'}</span>}</div>
        <div className="clamp2 small" style={{ minHeight: '2lh' }}>{ad.headline || ad.body || <span className="muted">No text</span>}</div>
        <div className="row between small muted" style={{ marginTop: 'auto' }}><span className="nowrap">{ad.platformRunDays !== null ? `${ad.platformRunDays} days running` : `Seen ${ad.observedDays} d`}</span><span className="ellipsis">{ad.landingDomain}</span></div>
        {onToggle && <Button size="sm" variant={selected ? 'tonal' : 'outlined'} icon={selected ? <Check size={16} /> : undefined} onClick={onToggle}>{selected ? 'Reference ad' : 'Use as reference'}</Button>}
      </div>
    </article>
  );
}

export function AdDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ad', id], queryFn: () => get(`/api/discover/ads/${id}`) });
  const fav = useMutation({ mutationFn: (on: boolean) => post(`/api/discover/ads/${id}/favorite`, { on }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['ad', id] }); qc.invalidateQueries({ queryKey: ['ads'] }); } });
  const a = q.data as (Ad & { group: { id: string; name: string } | null; projects: { id: string; name: string; role: string }[] }) | undefined;
  return (
    <Drawer title={a ? a.advertiser ?? 'Ad' : 'Ad'} onClose={onClose} actions={a && <Button variant="text" aria-label={a.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={a.favorite} icon={<Star size={20} fill={a.favorite ? 'currentColor' : 'none'} />} onClick={() => fav.mutate(!a.favorite)} />}>
      {!a ? <div className="stack"><Skeleton h={300} /><Skeleton h={20} /><Skeleton h={80} /></div> : (
        <div className="stack lg">
          {a.isSample && <Notice tone="warning" title="Sample data.">Fictional advertiser and creative for the guided demo.</Notice>}
          {a.media[0] ? <div className="media" style={{ maxHeight: 420 }}><img src={a.media[0].url} alt={`Ad creative by ${a.advertiser ?? 'advertiser'}`} style={{ objectFit: 'contain', maxHeight: 420, background: 'var(--surface-c-high)' }} /></div> : <Notice tone="neutral">This source does not provide the creative media. Open it in the ad library to view it.</Notice>}
          <div className="stack sm">
            {a.headline && <b style={{ font: 'var(--t-title-m)' }}>{a.headline}</b>}
            {a.body && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{a.body}</p>}
            {a.cta && <div><Badge tone="outline">{a.cta.replace(/_/g, ' ')}</Badge></div>}
          </div>
          <div className="grid c2">
            <Metric label="Reach" m={a.metrics.reach} kind="range" />
            <Metric label="Spend" m={a.metrics.spend} kind="money" />
            <Metric label="Impressions" m={a.metrics.impressions} />
            <Metric label="Likes" m={a.metrics.likes} />
          </div>
          <dl className="kv">
            <dt>Platform</dt><dd>{PLATFORM[a.platform] ?? a.platform}</dd>
            <dt>Status</dt><dd>{a.active === null ? 'Unknown' : a.active ? 'Active' : 'Stopped'}</dd>
            <dt>Running</dt><dd>{a.platformStart ? `${date(a.platformStart)} → ${a.platformEnd ? date(a.platformEnd) : 'now'} (${a.platformRunDays} days, from the platform)` : 'Start date not provided'}</dd>
            <dt>Observed by you</dt><dd>{date(a.firstObserved)} – {date(a.lastObserved)} ({a.observedDays} days)</dd>
            <dt>Countries</dt><dd>{a.countries.join(', ') || '—'}</dd>
            <dt>Landing page</dt><dd>{a.landingUrl ? <a href={a.landingUrl} target="_blank" rel="noreferrer noopener">{a.landingUrl}</a> : '—'}</dd>
            {a.sourceUrl && <><dt>Source</dt><dd><a href={a.sourceUrl} target="_blank" rel="noreferrer noopener" className="row">Open in ad library <ExternalLink size={14} /></a></dd></>}
            <dt>Product group</dt><dd>{a.group?.name ?? 'Not grouped'}</dd>
            {a.projects.length > 0 && <><dt>Used in</dt><dd>{a.projects.map(p => `${p.name} (${p.role})`).join(', ')}</dd></>}
          </dl>
          <Notice tone="neutral">Reference ads guide the angle and structure of your own creatives. Their footage, music, logos and voices are never reused.</Notice>
        </div>
      )}
    </Drawer>
  );
}

export interface Group { id: string; name: string; nameLocked: boolean; confidence: number; evidence: { kind: string; detail: string; weight: number }[]; conflicts: string[]; representative: Ad; adIds: string[]; advertisers: string[]; platforms: string[]; isSample: boolean; signals: Record<string, number | null>; score: { score: number | null; parts: { key: string; label: string; raw: number | null; normalized: number | null; weight: number; points: number }[]; skipped: string[]; disclaimer: string }; trend?: Trend }

export function GroupCard({ g, onOpen, rank }: { g: Group; onOpen: () => void; rank?: number }) {
  const m = g.representative?.media[0];
  return (
    <button onClick={onOpen} className="card hover-card group-card" aria-label={`Open product group ${g.name}`}>
      <div className="media ratio-43" style={{ borderRadius: 0 }}>
        {m ? <img src={m.url} alt="" loading="lazy" /> : null}
        <div className="overlay">{g.isSample && <SampleBadge />}{rank !== undefined && <Badge>#{rank}</Badge>}</div>
      </div>
      <div className="card-body stack sm" style={{ padding: 16 }}>
        <div className="row between top"><b className="clamp2" style={{ font: 'var(--t-title-s)' }}>{g.name}</b><span className="score" title={g.score.disclaimer}>{g.score.score ?? '—'}<small>/100</small></span></div>
        <div className="row wrap small muted" style={{ gap: 12 }}>
          <span className="row" style={{ gap: 4 }}><Layers size={14} aria-hidden />{g.adIds.length} ad{g.adIds.length === 1 ? '' : 's'}</span>
          <span>{g.advertisers.length} advertiser{g.advertisers.length === 1 ? '' : 's'}</span>
          <span>{g.platforms.map(p => PLATFORM[p] ?? p).join(' · ')}</span>
        </div>
        <div className="row between" style={{ gap: 8 }}><MomentumTag t={g.trend} /><Sparkline t={g.trend} width={110} height={22} /></div>
        <Meter value={g.score.score ?? 0} label="Opportunity score" />
        {g.conflicts.length > 0 && <span className="small qa-warn">Check grouping: {g.conflicts[0]}</span>}
      </div>
    </button>
  );
}

export function GroupDrawer({ g, onClose, onUse, useLabel, onOpenAd }: { g: Group; onClose: () => void; onUse?: (g: Group) => void; useLabel?: string; onOpenAd: (id: string) => void }) {
  const ads = useQuery({ queryKey: ['group-ads', g.id, g.adIds.join()], queryFn: async () => Promise.all(g.adIds.slice(0, 24).map(id => get<Ad>(`/api/discover/ads/${id}`))) });
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(g.name);
  const qc = useQueryClient();
  const onError = useErrorToast();
  const rename = useMutation({ mutationFn: () => patch(`/api/discover/groups/${g.id}`, { name }), onSuccess: () => { setRenaming(false); qc.invalidateQueries({ queryKey: ['groups'] }); qc.invalidateQueries({ queryKey: ['stores'] }); }, onError });
  return (
    <Drawer title={g.name} onClose={onClose} actions={onUse && <Button variant="filled" size="sm" icon={<ArrowRight size={16} />} onClick={() => onUse(g)}>{useLabel ?? 'Use this product'}</Button>}>
      <div className="stack lg">
        {g.isSample && <Notice tone="warning" title="Sample data.">A fictional product group for the guided demo.</Notice>}
        <TrendPanel t={g.trend} />
        <section className="card flat pad stack">
          <div className="row between"><span className="eyebrow">Opportunity score</span><span className="score" style={{ font: 'var(--t-headline)' }}>{g.score.score ?? '—'}<small>/100</small></span></div>
          <p className="small muted" style={{ margin: 0 }}>{g.score.disclaimer}</p>
          <div className="stack sm">
            {g.score.parts.filter(p => p.weight > 0).map(p => (
              <div key={p.key} className="stack" style={{ gap: 4 }}>
                <div className="row between small"><span>{p.label}</span><span className="num muted">{p.raw === null ? 'Unavailable' : `${formatRaw(p.key, p.raw)} · ${p.points} pts`}</span></div>
                {p.raw !== null ? <Meter value={(p.normalized ?? 0) * 100} label={p.label} /> : <div className="small muted">Not used — no data. The score is re-weighted over the signals that have data.</div>}
              </div>
            ))}
          </div>
        </section>
        <QuickProfit />
        <section className="stack sm">
          <div className="row between"><h3 className="section-title" style={{ margin: 0 }}>Why these ads are grouped</h3><Badge tone={g.confidence >= 0.8 ? 'success' : g.confidence >= 0.6 ? 'info' : 'warning'}>{Math.round(g.confidence * 100)}% confidence</Badge></div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{g.evidence.map((e, i) => <li key={i}>{e.detail}</li>)}</ul>
          {g.conflicts.length > 0 && <Notice tone="warning" title="Possible mix-up.">{g.conflicts.join(' ')}</Notice>}
          {renaming ? <div className="row"><input className="input sm grow" value={name} onChange={e => setName(e.target.value)} aria-label="Group name" /><Button size="sm" variant="filled" loading={rename.isPending} onClick={() => rename.mutate()}>Save</Button><Button size="sm" variant="text" onClick={() => setRenaming(false)}>Cancel</Button></div>
            : <div><Button size="sm" variant="text" onClick={() => setRenaming(true)}>Rename group</Button></div>}
        </section>
        <section className="stack sm">
          <h3 className="section-title" style={{ margin: 0 }}>{g.adIds.length} ads from {g.advertisers.length} advertiser{g.advertisers.length === 1 ? '' : 's'}</h3>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
            {(ads.data ?? []).map(a => (
              <button key={a.id} onClick={() => onOpenAd(a.id)} className="card hover-card" style={{ all: 'unset', cursor: 'pointer', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--outline-variant)' }}>
                <div className="media ratio-1" style={{ borderRadius: 0 }}>{a.media[0] && <img src={a.media[0].url} alt="" loading="lazy" />}</div>
                <div style={{ padding: 8 }} className="small"><div className="ellipsis"><b>{a.advertiser}</b></div><div className="muted">{a.platformRunDays ?? a.observedDays} d · {PLATFORM[a.platform]}</div></div>
              </button>
            ))}
            {ads.isLoading && [0, 1, 2].map(i => <Skeleton key={i} h={180} />)}
          </div>
        </section>
      </div>
    </Drawer>
  );
}

function formatRaw(key: string, v: number) {
  if (key === 'activeShare') return `${Math.round(v * 100)}%`;
  if (key === 'marginBps') return `${(v / 100).toFixed(0)}%`;
  if (key === 'engagementPerAd') return compact(v);
  return String(Math.round(v * 10) / 10);
}

const COUNTRIES = ['DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'PL', 'IE', 'BE', 'AT', 'GB'];

/** A connected source that Meta or TikTok still refuses: say why and what to do, step by step. */
function AccessProblem({ info, onEnterProduct }: { info: any; onEnterProduct?: () => void }) {
  const identity = info.id === 'meta_ad_library' && /facebook\.com\/ID|identity/i.test(info.lastError);
  if (!identity) return <Notice tone="warning" title={`${info.name}: the last search failed`}>{info.lastError}</Notice>;
  return (
    <Notice tone="warning" title="Meta hasn't opened the Ad Library to your Facebook account yet">
      <div className="stack sm">
        <span>Your Meta connection works. Meta only lets accounts that confirmed their identity search the Ad Library through its API.</span>
        <ol style={{ margin: 0, paddingLeft: 18 }}>
          <li>Open facebook.com/ID with the button below, signed in as the Facebook account you connected.</li>
          <li>Choose to confirm your identity, then upload a photo of your ID and confirm your country.</li>
          <li>Wait for Meta's email saying you're confirmed (usually 1–2 days, sometimes longer).</li>
          <li>Come back here and press Search. Nothing else needs changing.</li>
        </ol>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn tonal sm" href="https://www.facebook.com/ID" target="_blank" rel="noreferrer noopener">Open facebook.com/ID</a>
          {onEnterProduct && <Button size="sm" variant="text" onClick={onEnterProduct}>Meanwhile, enter a product you know</Button>}
        </div>
      </div>
    </Notice>
  );
}

export function SearchPanel({ onDone, sampleOnly, onEnterProduct }: { onDone?: () => void; sampleOnly?: boolean; onEnterProduct?: () => void }) {
  const providers = useQuery({ queryKey: ['ad-providers'], queryFn: () => get<any[]>('/api/discover/providers') });
  const [provider, setProvider] = useState(sampleOnly ? 'sample' : '');
  const [q, setQ] = useState('');
  const [countries, setCountries] = useState<string[]>(['DE', 'FR']);
  const [active, setActive] = useState<'active' | 'all'>('all');
  const [notes, setNotes] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ languages: '', dateFrom: '', dateTo: '', mediaType: 'all', advertiser: '' });
  const qc = useQueryClient();
  const toast = useToast();
  const onError = useErrorToast();
  const list = (providers.data ?? []).filter(p => !sampleOnly || p.id === 'sample');
  const current = provider || list.find(p => p.connected && p.id !== 'sample')?.id || list.find(p => p.id === 'sample')?.id || list[0]?.id || 'sample';
  const info = list.find(p => p.id === current);
  const m = useMutation({
    mutationFn: () => post('/api/discover/search', {
      provider: current, q, countries, activeStatus: active,
      ...(f.languages.trim() ? { languages: f.languages.toLowerCase().split(/[\s,]+/).filter(x => /^[a-z]{2}$/.test(x)) } : {}),
      ...(f.dateFrom ? { dateFrom: f.dateFrom } : {}), ...(f.dateTo ? { dateTo: f.dateTo } : {}),
      ...(f.mediaType !== 'all' ? { mediaType: f.mediaType } : {}), ...(f.advertiser.trim() ? { advertiser: f.advertiser.trim() } : {}),
    }),
    onSuccess: (r: any) => {
      const n = r.ids.length;
      if (n === 0) { setNotes([`No ads matched${q ? ` “${q}”` : ''} in ${info?.name ?? 'this source'}. Nothing was saved; try other keywords, countries or filters.`, ...(r.notes ?? [])]); return; }
      setNotes(r.notes ?? []); qc.invalidateQueries({ queryKey: ['groups'] }); qc.invalidateQueries({ queryKey: ['stores'] }); qc.invalidateQueries({ queryKey: ['ads'] }); qc.invalidateQueries({ queryKey: ['ad-providers'] }); toast({ text: `Saved ${n} ad${n === 1 ? '' : 's'}${q ? ` for “${q}”` : ''}` }); onDone?.();
    },
    // The panel below explains a failed search in full, so only unexpected errors become a toast.
    onError: (e: any) => { qc.invalidateQueries({ queryKey: ['ad-providers'] }); if (!/facebook\.com\/ID/.test(String(e?.message))) onError(e); },
  });
  return (
    <div className="card pad stack">
      <div className="row wrap" style={{ gap: 12 }}>
        <div className="field" style={{ width: 200 }}><label htmlFor="sp-prov">Source</label>
          <select id="sp-prov" className="select" value={current} onChange={e => setProvider(e.target.value)} disabled={sampleOnly}>
            {list.map(p => <option key={p.id} value={p.id}>{p.name}{p.id !== 'sample' && !p.connected ? ' (connect first)' : ''}</option>)}
          </select></div>
        <div className="field grow" style={{ minWidth: 220 }}><label htmlFor="sp-q">Keywords</label><input id="sp-q" className="input" value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. neck fan, sunset lamp" onKeyDown={e => e.key === 'Enter' && m.mutate()} /></div>
        <div className="field" style={{ width: 150 }}><label htmlFor="sp-active">Status</label><select id="sp-active" className="select" value={active} onChange={e => setActive(e.target.value as 'active' | 'all')}><option value="all">All ads</option><option value="active">Active only</option></select></div>
        <div style={{ alignSelf: 'flex-end' }}><Button variant="filled" icon={<Search size={18} />} loading={m.isPending} disabled={!!info && info.id !== 'sample' && !info.connected} onClick={() => m.mutate()}>Search</Button></div>
      </div>
      <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Countries">
        <span className="small muted" style={{ marginRight: 4 }} title="Meta's Ad Library returns commercial ads only for the EU, the UK and Brazil.">Countries (EU, UK and Brazil: the ad library's coverage)</span>
        {COUNTRIES.map(c => <button key={c} type="button" className="chip" style={{ height: 28 }} aria-pressed={countries.includes(c)} onClick={() => setCountries(x => x.includes(c) ? x.filter(y => y !== c) : [...x, c])}>{c}</button>)}
      </div>
      <div><Button size="sm" variant="text" aria-expanded={more} onClick={() => setMore(x => !x)}>{more ? 'Fewer filters' : 'More filters'}</Button></div>
      {more && (
        <div className="row wrap" style={{ gap: 12 }}>
          <div className="field" style={{ width: 150 }}><label htmlFor="sp-lang">Languages</label><input id="sp-lang" className="input" value={f.languages} placeholder="en, de" onChange={e => setF({ ...f, languages: e.target.value })} /></div>
          <div className="field" style={{ width: 160 }}><label htmlFor="sp-from">Running since</label><input id="sp-from" type="date" className="input" value={f.dateFrom} onChange={e => setF({ ...f, dateFrom: e.target.value })} /></div>
          <div className="field" style={{ width: 160 }}><label htmlFor="sp-to">Until</label><input id="sp-to" type="date" className="input" value={f.dateTo} onChange={e => setF({ ...f, dateTo: e.target.value })} /></div>
          <div className="field" style={{ width: 140 }}><label htmlFor="sp-fmt">Format</label><select id="sp-fmt" className="select" value={f.mediaType} onChange={e => setF({ ...f, mediaType: e.target.value })}><option value="all">Any</option><option value="video">Video</option><option value="image">Image</option></select></div>
          <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="sp-adv">Advertiser</label><input id="sp-adv" className="input" value={f.advertiser} maxLength={100} onChange={e => setF({ ...f, advertiser: e.target.value })} /></div>
          <p className="small muted" style={{ flexBasis: '100%', margin: 0 }}>Each ad library supports a different set of filters; ones it does not support are listed under the results. Platform, domain, language and date filters for saved ads are on the Ads tab.</p>
        </div>
      )}
      {info && info.id !== 'sample' && !info.connected && <Notice tone="info" title={`${info.name} isn't set up yet.`}>Connect it under <a href="/integrations">Integrations</a>; the steps there link to each page you need.{onEnterProduct ? <> Or skip research: <button type="button" className="linkish" onClick={onEnterProduct}>enter a product you already know</button>.</> : null}</Notice>}
      {info && info.id !== 'sample' && info.connected && info.lastError && <AccessProblem info={info} onEnterProduct={onEnterProduct} />}
      {info?.limitations?.length > 0 && <div className="small muted row top" style={{ gap: 6 }}><Info size={14} style={{ marginTop: 2 }} aria-hidden /><span>{info.limitations.join(' ')}</span></div>}
      {notes.map((n, i) => <Notice key={i} tone="neutral">{n}</Notice>)}
    </div>
  );
}

/** Products (grouped) and individual ads, with filters. Used globally and inside a project. */
export function DiscoverBrowser({ onUseGroup, useLabel, sampleOnly, excludeSample, references, onToggleReference, onEnterProduct, searchOpen }: {
  onUseGroup?: (g: Group) => void; useLabel?: string; sampleOnly?: boolean; excludeSample?: boolean; onEnterProduct?: () => void; searchOpen?: boolean;
  references?: string[]; onToggleReference?: (id: string) => void;
}) {
  const [view, setView] = useState<'trending' | 'groups' | 'stores' | 'grid' | 'table'>('trending');
  const [research, setResearch] = useState<ResearchFilter>(NO_FILTER);
  const [filter, setFilter] = useState({ q: '', platform: '', format: '', active: '', sort: 'newest', favorites: false, advertiser: '', domain: '', language: '', from: '', to: '' });
  const [openAd, setOpenAd] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [showSearch, setShowSearch] = useState(!!searchOpen);
  const adProviders = useQuery({ queryKey: ['ad-providers'], queryFn: () => get<any[]>('/api/discover/providers') });
  const sampleOffered = (adProviders.data ?? []).some(p => p.id === 'sample' && p.available !== false);
  const groups = useQuery({ queryKey: ['groups', filter.q, excludeSample], queryFn: () => get(`/api/discover/groups?q=${encodeURIComponent(filter.q)}${excludeSample ? '&includeSample=false' : ''}`), enabled: view === 'groups' || view === 'trending' || view === 'stores' });
  const params = new URLSearchParams({ q: filter.q, platform: filter.platform, format: filter.format, active: filter.active, sort: filter.sort, favorites: String(filter.favorites), limit: '120', ...(excludeSample ? { includeSample: 'false' } : {}), ...Object.fromEntries((['advertiser', 'domain', 'language', 'from', 'to'] as const).filter(k => filter[k].trim()).map(k => [k, filter[k].trim()])) });
  const ads = useQuery({ queryKey: ['ads', params.toString()], queryFn: () => get(`/api/discover/ads?${params}`), enabled: view === 'grid' || view === 'table' });
  const groupList: Group[] = useMemo(() => (groups.data?.groups ?? []).filter((g: Group) => !sampleOnly || g.isSample), [groups.data, sampleOnly]);
  const researched = useMemo(() => applyResearch(groupList, research), [groupList, research]);
  const groupView = view === 'groups' || view === 'trending' || view === 'stores';
  const adList: Ad[] = (ads.data?.ads ?? []).filter((a: Ad) => !sampleOnly || a.isSample);
  const empty = groupView ? !groups.isLoading && groupList.length === 0 && !filter.q : !ads.isLoading && adList.length === 0 && !filter.q;
  return (
    <div className="stack lg">
      <div className="row wrap between" style={{ gap: 12 }}>
        <Segmented label="View" value={view} onChange={setView} options={[{ value: 'trending', label: 'Trending', icon: <TrendingUp size={16} /> }, { value: 'groups', label: 'Products', icon: <Boxes size={16} /> }, { value: 'stores', label: 'Stores', icon: <Store size={16} /> }, { value: 'grid', label: 'Ads', icon: <LayoutGrid size={16} /> }, { value: 'table', label: 'Table', icon: <Rows3 size={16} /> }]} />
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="search" style={{ width: 260 }}><Search size={18} aria-hidden /><input className="input sm" placeholder="Filter saved results" aria-label="Filter saved results" value={filter.q} onChange={e => setFilter(f => ({ ...f, q: e.target.value }))} /></div>
          <Button variant={showSearch ? 'tonal' : 'outlined'} size="sm" icon={showSearch ? <X size={16} /> : <RefreshCw size={16} />} onClick={() => setShowSearch(s => !s)}>{showSearch ? 'Close' : 'New search'}</Button>
        </div>
      </div>
      {showSearch && <SearchPanel sampleOnly={sampleOnly} onEnterProduct={onEnterProduct} onDone={() => setShowSearch(false)} />}
      {!empty && (view === 'trending' || view === 'groups') && <>{view === 'trending' && <TrendSummary groups={groupList} f={research} setF={setResearch} />}<ResearchBar f={research} setF={setResearch} groups={groupList} /></>}
      {!groupView && (
        <div className="row wrap" style={{ gap: 8 }}>
          <SlidersHorizontal size={16} className="muted" aria-hidden />
          <select className="select sm" style={{ width: 'auto' }} aria-label="Platform" value={filter.platform} onChange={e => setFilter(f => ({ ...f, platform: e.target.value }))}><option value="">All platforms</option><option value="meta">Meta</option><option value="tiktok">TikTok</option></select>
          <select className="select sm" style={{ width: 'auto' }} aria-label="Format" value={filter.format} onChange={e => setFilter(f => ({ ...f, format: e.target.value }))}><option value="">Image and video</option><option value="image">Image</option><option value="video">Video</option></select>
          <select className="select sm" style={{ width: 'auto' }} aria-label="Status" value={filter.active} onChange={e => setFilter(f => ({ ...f, active: e.target.value }))}><option value="">Active and stopped</option><option value="active">Active</option><option value="inactive">Stopped</option></select>
          <select className="select sm" style={{ width: 'auto' }} aria-label="Sort" value={filter.sort} onChange={e => setFilter(f => ({ ...f, sort: e.target.value }))}><option value="newest">Newest</option><option value="longest">Longest running</option><option value="reach">Highest reach</option><option value="advertiser">Advertiser A–Z</option></select>
          <button type="button" className="chip" aria-pressed={filter.favorites} onClick={() => setFilter(f => ({ ...f, favorites: !f.favorites }))}><Star size={14} aria-hidden />Favorites</button>
          <input className="input sm" style={{ width: 150 }} aria-label="Advertiser" placeholder="Advertiser" value={filter.advertiser} onChange={e => setFilter(f => ({ ...f, advertiser: e.target.value }))} />
          <input className="input sm" style={{ width: 150 }} aria-label="Landing page domain" placeholder="Domain" value={filter.domain} onChange={e => setFilter(f => ({ ...f, domain: e.target.value }))} />
          <input className="input sm" style={{ width: 90 }} aria-label="Language code" placeholder="Lang" maxLength={2} value={filter.language} onChange={e => setFilter(f => ({ ...f, language: e.target.value.toLowerCase() }))} />
          <input className="input sm" type="date" style={{ width: 150 }} aria-label="Seen from" value={filter.from} onChange={e => setFilter(f => ({ ...f, from: e.target.value }))} />
          <input className="input sm" type="date" style={{ width: 150 }} aria-label="Seen until" value={filter.to} onChange={e => setFilter(f => ({ ...f, to: e.target.value }))} />
        </div>
      )}

      {empty ? (
        <div className="card"><Empty icon={<Search size={28} />} title="No ads saved yet" action={<Button variant="filled" onClick={() => setShowSearch(true)}>Search ads</Button>}>{sampleOffered ? 'Search a connected ad library, or use the sample source to try the flow.' : 'Connect an ad library under Integrations, then search it.'} Results are saved, grouped into products and scored.</Empty></div>
      ) : view === 'trending' ? (
        groups.isLoading ? <div className="stack">{[0, 1, 2, 3].map(i => <Skeleton key={i} h={76} r={12} />)}</div> :
          <TrendingBoard groups={researched} onOpen={setOpenGroup} />
      ) : view === 'stores' ? (
        <StoresView excludeSample={excludeSample} sampleOnly={sampleOnly} q={filter.q} onOpenGroup={id => { const g = groupList.find(x => x.id === id); if (g) setOpenGroup(g); }} />
      ) : view === 'groups' ? (
        groups.isLoading ? <div className="grid auto">{[0, 1, 2, 3].map(i => <Skeleton key={i} h={300} r={16} />)}</div> :
          researched.length ? <div className="grid auto">{researched.map((g, i) => <GroupCard key={g.id} g={g} rank={i + 1} onOpen={() => setOpenGroup(g)} />)}</div>
            : <div className="card"><Empty icon={<Boxes size={28} />} title="Nothing matches these filters">Clear a filter or run a new search.</Empty></div>
      ) : view === 'grid' ? (
        ads.isLoading ? <div className="grid auto-s">{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} h={280} r={16} />)}</div> :
          <div className="grid auto-s">{adList.map(a => <AdCard key={a.id} ad={a} onOpen={() => setOpenAd(a.id)} selected={references?.includes(a.id)} onToggle={onToggleReference ? () => onToggleReference(a.id) : undefined} />)}</div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Ad</th><th>Platform</th><th>Status</th><th className="r">Days running</th><th>Reach</th><th>Landing</th>{onToggleReference && <th>Reference</th>}</tr></thead>
            <tbody>{adList.map(a => (
              <tr key={a.id} className={references?.includes(a.id) ? 'selected' : ''}>
                <td><button className="row" style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }} onClick={() => setOpenAd(a.id)}><span className="thumb">{a.media[0] && <img src={a.media[0].url} alt="" />}</span><span className="stack" style={{ gap: 2, maxWidth: 320 }}><b className="ellipsis">{a.advertiser}</b><span className="small muted ellipsis">{a.headline ?? a.body}</span></span></button></td>
                <td>{PLATFORM[a.platform]}{a.isSample && <> <SampleBadge /></>}</td>
                <td>{a.active === null ? '—' : <Status value={a.active ? 'active' : 'paused'} />}</td>
                <td className="r num">{a.platformRunDays ?? '—'}</td>
                <td><span className="stack" style={{ gap: 0 }}><span className="num">{a.metrics.reach?.value ? (a.metrics.reach.value.upper ? `${compact(a.metrics.reach.value.lower)}–${compact(a.metrics.reach.value.upper)}` : compact(a.metrics.reach.value.lower ?? a.metrics.reach.value)) : 'Unavailable'}</span><Prov m={a.metrics.reach ?? { provenance: 'unavailable' }} /></span></td>
                <td className="muted ellipsis" style={{ maxWidth: 180 }}>{a.landingDomain}</td>
                {onToggleReference && <td><input type="checkbox" checked={!!references?.includes(a.id)} onChange={() => onToggleReference(a.id)} aria-label="Use as reference" style={{ width: 18, height: 18, accentColor: 'var(--primary)' }} /></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {openAd && <AdDrawer id={openAd} onClose={() => setOpenAd(null)} />}
      {openGroup && <GroupDrawer g={openGroup} onClose={() => setOpenGroup(null)} onUse={onUseGroup ? (g) => { setOpenGroup(null); onUseGroup(g); } : undefined} useLabel={useLabel} onOpenAd={id => setOpenAd(id)} />}
    </div>
  );
}
