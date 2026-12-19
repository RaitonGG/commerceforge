import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp, TrendingDown, Sparkles, Minus, Store, ExternalLink, ChevronRight, Users, Calculator, Flame, Clock, Target } from 'lucide-react';
import { get, post } from '../lib/api';
import { Badge, SampleBadge, Empty, Skeleton, MoneyInput, PctInput, Notice } from './ui';
import { money, pctBps, date } from '../lib/format';
import type { Group } from './discover';

/* Research tools for step 1. Every number is counted from the ads the user's
   ad libraries returned (or the labelled sample data): launch dates, stores
   and run days. Nothing here estimates sales, orders or revenue. */

export type Momentum = 'new' | 'rising' | 'steady' | 'cooling';
export type Competition = 'low' | 'medium' | 'high';
export interface Trend {
  weekly: number[] | null; weekStarts: string[]; recent: number; prior: number; basis: 'platform' | 'mixed' | null;
  firstStart: string | null; latestStart: string | null; datedAds: number; activeAds: number | null;
  momentum: Momentum | null; reason: string | null; competition: Competition | null; advertisers: number;
}

const PLATFORM: Record<string, string> = { meta: 'Meta', tiktok: 'TikTok' };

export const MOMENTUM: Record<Momentum, { label: string; tone: 'success' | 'primary' | 'info' | 'outline'; icon: ReactNode; hint: string }> = {
  rising: { label: 'Rising', tone: 'success', icon: <TrendingUp size={13} aria-hidden />, hint: 'More ads launched in the last 14 days than in the 14 before.' },
  new: { label: 'New', tone: 'primary', icon: <Sparkles size={13} aria-hidden />, hint: 'The first ad started less than 14 days ago.' },
  steady: { label: 'Steady', tone: 'info', icon: <Minus size={13} aria-hidden />, hint: 'Ads keep launching at about the same pace.' },
  cooling: { label: 'Cooling', tone: 'outline', icon: <TrendingDown size={13} aria-hidden />, hint: 'No new ads lately, or none still running.' },
};
const COMPETITION: Record<Competition, { label: string; tone: 'success' | 'info' | 'warning' }> = {
  low: { label: 'Few stores', tone: 'success' }, medium: { label: 'Some stores', tone: 'info' }, high: { label: 'Many stores', tone: 'warning' },
};

export function MomentumTag({ t }: { t: Trend | undefined }) {
  if (!t?.momentum) return <Badge tone="outline" title="No ad in this product has a start date, so there is no trend.">No dates</Badge>;
  const m = MOMENTUM[t.momentum];
  return <Badge tone={m.tone} title={t.reason ?? m.hint}>{m.icon}{m.label}</Badge>;
}
export function CompetitionTag({ t }: { t: Trend | undefined }) {
  if (!t?.competition) return null;
  const c = COMPETITION[t.competition];
  return <Badge tone={c.tone} title={`${t.advertisers} store${t.advertisers === 1 ? '' : 's'} advertising it`}><Users size={12} aria-hidden />{c.label}</Badge>;
}

/** Ads launched per week, oldest to newest. The last two weeks are the "recent" window. */
export function Sparkline({ t, width = 150, height = 36, labelled }: { t: Trend | undefined; width?: number; height?: number; labelled?: boolean }) {
  if (!t?.weekly) return <span className="small muted" style={{ width, display: 'inline-block' }}>No launch dates</span>;
  const max = Math.max(1, ...t.weekly);
  const n = t.weekly.length;
  const gap = 3;
  const bw = (width - gap * (n - 1)) / n;
  const total = t.weekly.reduce((s, x) => s + x, 0);
  const desc = `Ads launched per week over ${n} weeks: ${t.weekly.join(', ')}`;
  return (
    <span className="spark" style={{ display: 'block' }}>
      <svg viewBox={`0 0 ${width} ${height + (labelled ? 16 : 0)}`} style={{ width: '100%', maxWidth: width, height: 'auto' }} role="img" aria-label={desc}>
        <title>{desc}</title>
        {t.weekly.map((v, i) => {
          const h = v === 0 ? 2 : Math.max(4, (v / max) * height);
          const recent = i >= n - 2;
          return <rect key={i} x={i * (bw + gap)} y={height - h} width={bw} height={h} rx={Math.min(3, bw / 2)} className={v === 0 ? 'bar zero' : recent ? 'bar hot' : 'bar'}><title>{`Week of ${t.weekStarts[i]}: ${v} ad${v === 1 ? '' : 's'} launched`}</title></rect>;
        })}
        {labelled && <>
          <text x={0} y={height + 13} className="spark-label">{shortDate(t.weekStarts[0])}</text>
          <text x={width} y={height + 13} textAnchor="end" className="spark-label">this week</text>
        </>}
      </svg>
      {labelled && <span className="small muted" style={{ display: 'block', marginTop: 6 }}>{total} of {t.datedAds} dated ad{t.datedAds === 1 ? '' : 's'} launched in these {n} weeks.{t.basis === 'mixed' ? ' Ads the library gave no start date for are left out.' : ''}</span>}
    </span>
  );
}
const shortDate = (d: string) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/* ---------- Filters and presets ---------- */

export interface ResearchFilter { momentum: '' | Momentum; competition: '' | Competition; platform: string; minDays: number; running: boolean; sort: 'trend' | 'score' | 'longest' | 'stores' | 'newest' }
export const NO_FILTER: ResearchFilter = { momentum: '', competition: '', platform: '', minDays: 0, running: false, sort: 'trend' };
export const PRESETS: { id: string; label: string; icon: ReactNode; hint: string; f: Partial<ResearchFilter> }[] = [
  { id: 'rising-few', label: 'Rising, few stores', icon: <Flame size={14} aria-hidden />, hint: 'More launches lately and at most two stores selling it.', f: { momentum: 'rising', competition: 'low', sort: 'trend' } },
  { id: 'proven', label: 'Proven: running 30+ days', icon: <Clock size={14} aria-hidden />, hint: 'An ad has been running a month or more, and some are still on.', f: { minDays: 30, running: true, sort: 'longest' } },
  { id: 'new', label: 'Just appeared', icon: <Sparkles size={14} aria-hidden />, hint: 'First ad started in the last 14 days.', f: { momentum: 'new', sort: 'newest' } },
  { id: 'crowded', label: 'Validated by many stores', icon: <Target size={14} aria-hidden />, hint: 'Six or more stores advertise it: demand is proven, so is competition.', f: { competition: 'high', sort: 'stores' } },
];
const tagRank: Record<Momentum, number> = { rising: 3, new: 2, steady: 1, cooling: 0 };
/** Same order as trendRank in server/src/core/trends.ts. */
export function trendRank(t: Trend | undefined) { return !t?.momentum ? -1 : tagRank[t.momentum] * 100000 + Math.min(t.recent, 999) * 100 + Math.min(99, Math.max(0, t.recent - t.prior)); }

export function applyResearch(groups: (Group & { trend?: Trend })[], f: ResearchFilter) {
  const out = groups.filter(g => {
    const t = g.trend;
    if (f.momentum && t?.momentum !== f.momentum) return false;
    if (f.competition && t?.competition !== f.competition) return false;
    if (f.platform && !g.platforms.includes(f.platform)) return false;
    if (f.minDays && (g.signals.longestRunDays ?? 0) < f.minDays) return false;
    if (f.running && !(t?.activeAds && t.activeAds > 0)) return false;
    return true;
  });
  const by: Record<ResearchFilter['sort'], (a: Group & { trend?: Trend }, b: Group & { trend?: Trend }) => number> = {
    trend: (a, b) => trendRank(b.trend) - trendRank(a.trend) || (b.score.score ?? -1) - (a.score.score ?? -1),
    score: (a, b) => (b.score.score ?? -1) - (a.score.score ?? -1),
    longest: (a, b) => (b.signals.longestRunDays ?? -1) - (a.signals.longestRunDays ?? -1),
    stores: (a, b) => b.advertisers.length - a.advertisers.length,
    newest: (a, b) => Date.parse(b.trend?.firstStart ?? '1970') - Date.parse(a.trend?.firstStart ?? '1970'),
  };
  return [...out].sort(by[f.sort]);
}

export function ResearchBar({ f, setF, groups }: { f: ResearchFilter; setF: (f: ResearchFilter) => void; groups: (Group & { trend?: Trend })[] }) {
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of PRESETS) c[p.id] = applyResearch(groups, { ...NO_FILTER, ...p.f }).length;
    return c;
  }, [groups]);
  const active = PRESETS.find(p => JSON.stringify({ ...NO_FILTER, ...p.f }) === JSON.stringify(f));
  const set = (patch: Partial<ResearchFilter>) => setF({ ...f, ...patch });
  const dirty = JSON.stringify(f) !== JSON.stringify(NO_FILTER);
  return (
    <div className="research-bar stack sm">
      <div className="row wrap" style={{ gap: 8 }} role="group" aria-label="Quick picks">
        <span className="eyebrow" style={{ marginRight: 4 }}>Quick picks</span>
        {PRESETS.map(p => (
          <button key={p.id} type="button" className="chip preset" aria-pressed={active?.id === p.id} title={p.hint} disabled={counts[p.id] === 0 && active?.id !== p.id}
            onClick={() => setF(active?.id === p.id ? NO_FILTER : { ...NO_FILTER, ...p.f })}>
            {p.icon}{p.label}<span className="chip-count">{counts[p.id]}</span>
          </button>
        ))}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Trend" value={f.momentum} onChange={e => set({ momentum: e.target.value as ResearchFilter['momentum'] })}>
          <option value="">Any trend</option><option value="rising">Rising</option><option value="new">New</option><option value="steady">Steady</option><option value="cooling">Cooling</option>
        </select>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Competition" value={f.competition} onChange={e => set({ competition: e.target.value as ResearchFilter['competition'] })}>
          <option value="">Any stores</option><option value="low">1–2 stores</option><option value="medium">3–5 stores</option><option value="high">6+ stores</option>
        </select>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Platform" value={f.platform} onChange={e => set({ platform: e.target.value })}>
          <option value="">All platforms</option><option value="meta">Meta</option><option value="tiktok">TikTok</option>
        </select>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Running at least" value={f.minDays} onChange={e => set({ minDays: Number(e.target.value) })}>
          <option value={0}>Any run time</option><option value={7}>7+ days</option><option value={30}>30+ days</option><option value={60}>60+ days</option>
        </select>
        <button type="button" className="chip" aria-pressed={f.running} onClick={() => set({ running: !f.running })}>Still running</button>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Sort" value={f.sort} onChange={e => set({ sort: e.target.value as ResearchFilter['sort'] })}>
          <option value="trend">Trending first</option><option value="score">Best score</option><option value="longest">Longest running</option><option value="stores">Most stores</option><option value="newest">Newest</option>
        </select>
        {dirty && <button type="button" className="btn text sm" onClick={() => setF(NO_FILTER)}>Clear</button>}
      </div>
    </div>
  );
}

/* ---------- Trending board ---------- */

export function TrendSummary({ groups, f, setF }: { groups: (Group & { trend?: Trend })[]; f: ResearchFilter; setF: (f: ResearchFilter) => void }) {
  const tiles: (Momentum)[] = ['rising', 'new', 'steady', 'cooling'];
  return (
    <div className="trend-tiles" role="group" aria-label="Products by trend">
      {tiles.map(m => {
        const n = groups.filter(g => g.trend?.momentum === m).length;
        const on = f.momentum === m;
        return (
          <button key={m} type="button" className={`trend-tile ${m}`} aria-pressed={on} onClick={() => setF({ ...f, momentum: on ? '' : m })} title={MOMENTUM[m].hint}>
            <span className="row" style={{ gap: 6 }}>{MOMENTUM[m].icon}<span className="small">{MOMENTUM[m].label}</span></span>
            <b className="num">{n}</b>
            <span className="small muted">product{n === 1 ? '' : 's'}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TrendingBoard({ groups, onOpen }: { groups: (Group & { trend?: Trend })[]; onOpen: (g: Group) => void }) {
  if (!groups.length) return <div className="card"><Empty icon={<TrendingUp size={28} />} title="Nothing matches these filters">Clear a filter or run a new search to add more products.</Empty></div>;
  return (
    <ol className="trend-board card" aria-label="Trending products">
      {groups.map((g, i) => {
        const t = g.trend;
        const m = g.representative?.media[0];
        return (
          <li key={g.id}>
            <button type="button" className="trend-row" onClick={() => onOpen(g)}>
              <span className="rank num">{i + 1}</span>
              <span className="thumb lg">{m && <img src={m.url} alt="" loading="lazy" />}</span>
              <span className="stack name" style={{ gap: 4, minWidth: 0 }}>
                <b className="ellipsis">{g.name}</b>
                <span className="row wrap small muted" style={{ gap: 6 }}>
                  <span>{g.adIds.length} ad{g.adIds.length === 1 ? '' : 's'}</span><span aria-hidden>·</span>
                  <span>{g.advertisers.length} store{g.advertisers.length === 1 ? '' : 's'}</span><span aria-hidden>·</span>
                  <span>{g.platforms.map(p => PLATFORM[p] ?? p).join(', ')}</span>
                  {g.isSample && <SampleBadge />}
                </span>
              </span>
              <span className="spark-cell"><Sparkline t={t} /></span>
              <span className="stack launches" style={{ gap: 0 }}>
                {t?.weekly ? <><b className="num">+{t.recent}</b><span className="small muted">new ads, 14 days</span></> : <span className="small muted">—</span>}
              </span>
              <span className="stack tags" style={{ gap: 4, alignItems: 'flex-start' }}><MomentumTag t={t} /><CompetitionTag t={t} /></span>
              <span className="stack days" style={{ gap: 0 }}>
                {g.signals.longestRunDays !== null ? <><b className="num">{g.signals.longestRunDays} d</b><span className="small muted">longest run</span></> : <span className="small muted">—</span>}
              </span>
              <span className="score" title={g.score.disclaimer}>{g.score.score ?? '—'}<small>/100</small></span>
              <ChevronRight size={18} className="muted chev" aria-hidden />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Larger chart and the facts behind the tag, for the product drawer. */
export function TrendPanel({ t }: { t: Trend | undefined }) {
  if (!t) return null;
  return (
    <section className="card flat pad stack">
      <div className="row between"><span className="eyebrow">Launch trend</span><span className="row" style={{ gap: 6 }}><MomentumTag t={t} /><CompetitionTag t={t} /></span></div>
      {t.weekly ? <Sparkline t={t} width={420} height={72} labelled /> : <p className="small muted" style={{ margin: 0 }}>None of these ads has a start date, so there is no trend to show.</p>}
      {t.reason && <p className="small" style={{ margin: 0 }}>{t.reason}</p>}
      <div className="facts">
        <div><span className="small muted">First ad</span><b>{date(t.firstStart)}</b></div>
        <div><span className="small muted">Latest ad</span><b>{date(t.latestStart)}</b></div>
        <div><span className="small muted">Still running</span><b>{t.activeAds === null ? 'Not reported' : `${t.activeAds} ad${t.activeAds === 1 ? '' : 's'}`}</b></div>
        <div><span className="small muted">Stores</span><b>{t.advertisers}</b></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Counted from ad start dates. It shows how many stores are launching ads, not how many units sell.</p>
    </section>
  );
}

/* ---------- Top stores ---------- */

interface StoreRow { name: string; url: string | null; domains: string[]; platforms: string[]; ads: number; activeAds: number | null; longestRunDays: number; startedLast14: number | null; latestStart: string | null; products: { id: string; name: string; ads: number }[]; thumb: string | null; isSample: boolean }

export function StoresView({ excludeSample, sampleOnly, onOpenGroup, q }: { excludeSample?: boolean; sampleOnly?: boolean; onOpenGroup: (id: string) => void; q: string }) {
  const stores = useQuery({ queryKey: ['stores', excludeSample], queryFn: () => get<{ stores: StoreRow[] }>(`/api/discover/stores${excludeSample ? '?includeSample=false' : ''}`) });
  const [sort, setSort] = useState<'products' | 'ads' | 'longest' | 'recent'>('products');
  const list = useMemo(() => {
    const rows = (stores.data?.stores ?? []).filter(s => (!sampleOnly || s.isSample) && (!q || `${s.name} ${s.domains.join(' ')} ${s.products.map(p => p.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
    const by = { products: (a: StoreRow, b: StoreRow) => b.products.length - a.products.length || b.ads - a.ads, ads: (a: StoreRow, b: StoreRow) => b.ads - a.ads, longest: (a: StoreRow, b: StoreRow) => b.longestRunDays - a.longestRunDays, recent: (a: StoreRow, b: StoreRow) => (b.startedLast14 ?? -1) - (a.startedLast14 ?? -1) };
    return [...rows].sort(by[sort]);
  }, [stores.data, sort, sampleOnly, q]);
  if (stores.isLoading) return <div className="stack">{[0, 1, 2].map(i => <Skeleton key={i} h={96} r={16} />)}</div>;
  if (!list.length) return <div className="card"><Empty icon={<Store size={28} />} title="No stores yet">Search an ad library: the stores behind the ads show up here with what they sell.</Empty></div>;
  return (
    <div className="stack">
      <div className="row wrap between" style={{ gap: 8 }}>
        <p className="small muted" style={{ margin: 0 }}>The stores behind your saved ads and what they advertise. A store pushing several products, or launching ads every week, is one to watch.</p>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Sort stores" value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
          <option value="products">Sort: most products</option><option value="ads">Sort: most ads</option><option value="longest">Sort: longest running ad</option><option value="recent">Sort: launched most lately</option>
        </select>
      </div>
      <div className="grid auto">
        {list.map(s => (
          <article key={s.name} className="card store-card">
            <header className="row" style={{ gap: 12 }}>
              <span className="thumb">{s.thumb && <img src={s.thumb} alt="" loading="lazy" />}</span>
              <span className="stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                <b className="ellipsis">{s.name}</b>
                <span className="small muted ellipsis">{s.domains[0] ?? '—'}{s.platforms.length ? ` · ${s.platforms.map(p => PLATFORM[p] ?? p).join(', ')}` : ''}</span>
              </span>
              {s.isSample && <SampleBadge />}
              {s.url && !s.isSample && <a className="btn text sm icon-only" href={s.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${s.name}'s site`}><ExternalLink size={16} /></a>}
            </header>
            <div className="facts four">
              <div><b className="num">{s.products.length}</b><span className="small muted">product{s.products.length === 1 ? '' : 's'}</span></div>
              <div><b className="num">{s.ads}</b><span className="small muted">ads</span></div>
              <div><b className="num">{s.activeAds ?? '—'}</b><span className="small muted">running</span></div>
              <div><b className="num">{s.longestRunDays} d</b><span className="small muted">longest</span></div>
            </div>
            {s.startedLast14 !== null && s.startedLast14 > 0 && <span className="small" style={{ color: 'var(--success)' }}><TrendingUp size={13} aria-hidden style={{ verticalAlign: -2 }} /> {s.startedLast14} new ad{s.startedLast14 === 1 ? '' : 's'} in the last 14 days</span>}
            <div className="stack" style={{ gap: 4 }}>
              <span className="eyebrow">Advertising</span>
              <div className="row wrap" style={{ gap: 6 }}>
                {s.products.slice(0, 4).map(p => <button key={p.id} type="button" className="chip" onClick={() => onOpenGroup(p.id)} title={`${p.ads} ad${p.ads === 1 ? '' : 's'} for this product`}>{p.name}<span className="chip-count">{p.ads}</span></button>)}
                {s.products.length > 4 && <span className="small muted">+{s.products.length - 4} more</span>}
                {!s.products.length && <span className="small muted">Not grouped yet</span>}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/* ---------- Quick profit check ---------- */

const CURRENCIES = ['EUR', 'USD', 'GBP'];
export function QuickProfit() {
  const [currency, setCurrency] = useState('EUR');
  const [price, setPrice] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [ship, setShip] = useState<number | null>(null);
  const [feeBps, setFeeBps] = useState<number | null>(290);
  const [feeFixed, setFeeFixed] = useState<number | null>(30);
  const ready = price !== null && cost !== null && ship !== null && feeBps !== null && feeFixed !== null;
  const [res, setRes] = useState<any>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    setRes(null); setFailed(null);
    if (!ready) return;
    let live = true;
    const h = setTimeout(() => {
      post('/api/economics/preview', { currency, priceCents: price, productCostCents: cost, shippingCents: ship, packagingCents: 0, paymentFeeBps: feeBps, paymentFixedCents: feeFixed, platformFeeBps: 0, dutiesBps: 0, refundAllowanceBps: 0, otherCents: 0, assumedCpaCents: null })
        .then(r => { if (live) setRes(r.result); })
        .catch(e => { if (live) setFailed(e instanceof Error ? e.message : 'The check could not run.'); });
    }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [ready, currency, price, cost, ship, feeBps, feeFixed]);
  const loss = res && res.contributionCents !== null && res.contributionCents <= 0;
  return (
    <section className="card flat pad stack">
      <div className="row between"><span className="eyebrow row" style={{ gap: 6 }}><Calculator size={14} aria-hidden />Quick profit check</span>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Currency" value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Type what you would charge and what a supplier asks. Step 2 finds real supplier prices and asks for every cost.</p>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
        <MoneyInput label="You sell at" value={price} onChange={setPrice} currency={currency} />
        <MoneyInput label="Supplier price" value={cost} onChange={setCost} currency={currency} />
        <MoneyInput label="Shipping" value={ship} onChange={setShip} currency={currency} />
        <PctInput label="Card fee" value={feeBps} onChange={setFeeBps} hint="Typical, change it" />
        <MoneyInput label="Fee per order" value={feeFixed} onChange={setFeeFixed} currency={currency} hint="Typical, change it" />
      </div>
      {!ready ? <p className="small muted" style={{ margin: 0 }}>Fill in the three prices to see the profit per sale.</p> : res && (
        <div className="profit-out" data-loss={loss || undefined}>
          <div><span className="small muted">Profit per sale, before ads</span><b className="num">{money(res.contributionCents, currency)}</b></div>
          <div><span className="small muted">Margin</span><b className="num">{pctBps(res.contributionMarginBps)}</b></div>
          <div><span className="small muted">Most you can pay for a sale</span><b className="num">{money(res.breakEvenCpaCents, currency)}</b></div>
          <div><span className="small muted">Break-even return on ad spend</span><b className="num">{res.breakEvenRoas === null ? '—' : `${res.breakEvenRoas}×`}</b></div>
        </div>
      )}
      {failed && <Notice tone="error" title="The profit check could not run.">{failed}</Notice>}
      {loss && <Notice tone="warning" title="No profit at this price.">Raise the price or find a cheaper supplier.</Notice>}
      <p className="small muted" style={{ margin: 0 }}>Not counted here: packaging, store platform fees, duties and refunds. A quick estimate only.</p>
    </section>
  );
}
