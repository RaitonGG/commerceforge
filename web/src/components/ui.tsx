import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle, CircleSlash } from 'lucide-react';
import { money, compact, num } from '../lib/format';

/* ---------- Button ---------- */
type Variant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger' | 'danger-text';
export function Button({ variant = 'outlined', size, loading, icon, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined} className={`btn ${variant} ${size ?? ''} ${!children ? 'icon' : ''} ${className}`}>
      {loading ? <Loader2 size={18} className="spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/* ---------- Badges ---------- */
export function Badge({ tone, children, title }: { tone?: 'primary' | 'success' | 'warning' | 'error' | 'info' | 'outline' | 'sample'; children: ReactNode; title?: string }) {
  return <span className={`badge ${tone ?? ''}`} title={title}>{children}</span>;
}
export const SampleBadge = () => <Badge tone="sample" title="Fictional demo data. It can never be published.">Sample data</Badge>;

const STATUS_TONE: Record<string, 'primary' | 'success' | 'warning' | 'error' | 'info' | 'outline' | undefined> = {
  completed: 'success', approved: 'success', published: 'success', succeeded: 'success', connected: 'success', configured: 'info', active: 'success',
  review: 'primary', ready: 'info', authorized: 'primary', processing: 'info', running: 'info', queued: 'outline', publishing: 'info',
  needs_input: 'warning', incomplete: 'warning', waiting_on_provider: 'warning', paused: 'warning', stale: 'warning',
  failed: 'error', blocked: 'error', error: 'error', rejected: 'error', cancelled: 'outline',
  draft: 'outline', not_started: 'outline', not_connected: 'outline', planned: 'outline', built_in: 'info', archived: 'outline',
};
const STATUS_LABEL: Record<string, string> = { not_started: 'Not started', needs_input: 'Needs input', not_connected: 'Not connected', built_in: 'Built in', implemented_unverified: 'Unverified', waiting_on_provider: 'Waiting on approval' };
export function Status({ value }: { value: string }) {
  return <Badge tone={STATUS_TONE[value]}>{STATUS_LABEL[value] ?? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' ')}</Badge>;
}

/* ---------- Metric with provenance ---------- */
export interface MetricV { value: any; provenance: 'provider' | 'observed' | 'estimated' | 'derived' | 'unavailable'; source?: string; asOf?: string; method?: string; note?: string; }
const PROV_LABEL = { provider: 'Provider', observed: 'Observed', estimated: 'Estimate', derived: 'Calculated', unavailable: 'Unavailable' } as const;
export function Prov({ m, label }: { m: Pick<MetricV, 'provenance' | 'source' | 'asOf' | 'method' | 'note'>; label?: string }) {
  const tip = [label ?? PROV_LABEL[m.provenance], m.source, m.method && `Method: ${m.method}`, m.asOf && `As of ${new Date(m.asOf).toLocaleString()}`, m.note].filter(Boolean).join(' · ');
  return <span className={`prov ${m.provenance}`} title={tip}><i aria-hidden />{label ?? PROV_LABEL[m.provenance]}<span className="sr-only">: {tip}</span></span>;
}
export function formatMetric(m: MetricV | undefined, kind: 'count' | 'money' | 'pct' | 'ratio' | 'range' = 'count', currency = 'USD') {
  if (!m || m.value === null || m.value === undefined) return null;
  const v = m.value;
  if (typeof v === 'object' && 'lower' in v) return v.upper ? `${compact(v.lower)}–${compact(v.upper)}` : `${compact(v.lower)}+`;
  if (kind === 'money') return money(v, currency);
  if (kind === 'pct') return `${Number(v).toFixed(2)}%`;
  if (kind === 'ratio') return Number(v).toFixed(2);
  return num(v);
}
export function Metric({ label, m, kind, currency, big }: { label: string; m?: MetricV; kind?: 'count' | 'money' | 'pct' | 'ratio' | 'range'; currency?: string; big?: boolean }) {
  const metric: MetricV = m ?? { value: null, provenance: 'unavailable', note: 'Not supplied' };
  const v = formatMetric(metric, kind, currency);
  return (
    <div className={`metric ${big ? 'big' : ''}`}>
      <span className="k">{label}</span>
      <span className={`v ${v === null ? 'na' : ''}`}>{v ?? 'Unavailable'}</span>
      <Prov m={metric} />
    </div>
  );
}

/* ---------- Notice / empty / spinner ---------- */
export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warning' | 'error' | 'success' | 'neutral'; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const Icon = tone === 'warning' ? AlertTriangle : tone === 'error' ? XCircle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`notice ${tone === 'neutral' ? '' : tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={18} aria-hidden />
      <div className="grow">{title && <b>{title} </b>}{children}</div>
      {action}
    </div>
  );
}
export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">{icon && <div className="art">{icon}</div>}<h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}
export const Spinner = ({ size = 20 }: { size?: number }) => <Loader2 size={size} className="spin" style={{ animation: 'spin .8s linear infinite' }} aria-label="Loading" />;
export const Skeleton = ({ h = 16, w = '100%', r }: { h?: number | string; w?: number | string; r?: number }) => <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden />;
export function PageLoading() {
  return <div className="stack lg" aria-busy><Skeleton h={36} w={280} /><div className="grid c3"><Skeleton h={120} /><Skeleton h={120} /><Skeleton h={120} /></div><Skeleton h={320} /></div>;
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return <Empty icon={<CircleSlash size={28} />} title="This could not load" action={retry && <Button onClick={retry}>Try again</Button>}>{msg}</Empty>;
}

/* ---------- Fields ---------- */
export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return <div className="field"><label htmlFor={htmlFor}>{label}</label>{children}{error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}</div>;
}
export function TextField({ label, hint, error, pre, post, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string | null; pre?: string; post?: string }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <div className="input-wrap">
        {pre && <span className="pre">{pre}</span>}
        <input id={id} className={`input ${pre ? 'has-pre' : ''} ${post ? 'has-post' : ''}`} aria-invalid={!!error || undefined} {...rest} />
        {post && <span className="post">{post}</span>}
      </div>
    </Field>
  );
}

/** Edits a cent amount as a decimal string; empty means "unknown" (null), never zero. */
export function MoneyInput({ label, value, onChange, currency = 'USD', hint, disabled }: { label: ReactNode; value: number | null; onChange: (v: number | null) => void; currency?: string; hint?: ReactNode; disabled?: boolean }) {
  const [text, setText] = useState(value === null ? '' : (value / 100).toFixed(2));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setText(value === null ? '' : (value / 100).toFixed(2)); last.current = value; } }, [value]);
  const symbol = new Intl.NumberFormat(undefined, { style: 'currency', currency }).formatToParts(0).find(p => p.type === 'currency')?.value ?? '';
  return <TextField label={label} hint={hint} inputMode="decimal" pre={symbol.length <= 2 ? symbol : undefined} value={text} disabled={disabled} placeholder="Needs input"
    onChange={e => { setText(e.target.value); const t = e.target.value.trim(); if (/^\d+([.,]\d{0,2})?$/.test(t)) { const v = Math.round(Number(t.replace(',', '.')) * 100); last.current = v; onChange(v); } }}
    onBlur={() => { const t = text.trim(); const v = t === '' ? null : Math.round(Number(t.replace(',', '.')) * 100); if (v !== null && (!Number.isFinite(v) || v < 0)) { setText(value === null ? '' : (value / 100).toFixed(2)); return; } last.current = v; onChange(v); }} />;
}
export function PctInput({ label, value, onChange, hint }: { label: ReactNode; value: number | null; onChange: (v: number | null) => void; hint?: ReactNode }) {
  const [text, setText] = useState(value === null ? '' : String(value / 100));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setText(value === null ? '' : String(value / 100)); last.current = value; } }, [value]);
  return <TextField label={label} hint={hint} inputMode="decimal" post="%" value={text} placeholder="Needs input"
    onChange={e => { setText(e.target.value); const t = e.target.value.trim(); if (/^\d+([.,]\d{0,2})?$/.test(t)) { const v = Math.round(Number(t.replace(',', '.')) * 100); if (v <= 10000) { last.current = v; onChange(v); } } }}
    onBlur={() => { const t = text.trim(); const v = t === '' ? null : Math.round(Number(t.replace(',', '.')) * 100); if (v !== null && (!Number.isFinite(v) || v < 0 || v > 10000)) { setText(value === null ? '' : String(value / 100)); return; } last.current = v; onChange(v); }} />;
}

/* ---------- Dialog / Drawer ---------- */
function useEsc(onClose: () => void) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
}
function useFocusTrap(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    // Start at the top of the dialog so its title and key figure are read first; [autofocus] opts a field in.
    const first = el?.querySelector<HTMLElement>('[autofocus]') ?? el;
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !el) return;
      const f = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    el?.addEventListener('keydown', onKey);
    return () => { el?.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [ref]);
}
export function Dialog({ title, children, onClose, actions, wide, label }: { title: ReactNode; children: ReactNode; onClose: () => void; actions?: ReactNode; wide?: boolean; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEsc(onClose); useFocusTrap(ref);
  return createPortal(<>
    <div className="scrim" onClick={onClose} />
    <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)} ref={ref} tabIndex={-1}>
      <h2>{title}</h2>
      <div className="dialog-body">{children}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  </>, document.body);
}
export function Drawer({ title, children, onClose, actions }: { title: ReactNode; children: ReactNode; onClose: () => void; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEsc(onClose); useFocusTrap(ref);
  return createPortal(<>
    <div className="scrim" onClick={onClose} />
    <aside className="drawer" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Details'} ref={ref} tabIndex={-1}>
      <div className="drawer-head"><div className="grow" style={{ font: 'var(--t-title-m)' }}>{title}</div>{actions}<Button variant="text" data-close aria-label="Close" icon={<X size={20} />} onClick={onClose} /></div>
      <div className="drawer-body">{children}</div>
    </aside>
  </>, document.body);
}

/* ---------- Toasts ---------- */
interface ToastT { id: number; text: string; tone?: 'error'; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(t: Omit<ToastT, 'id'>) => void>(() => {});
export function ToastHost({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastT[]>([]);
  const push = useCallback((t: Omit<ToastT, 'id'>) => {
    const id = Math.random();
    setItems(x => [...x.slice(-2), { ...t, id }]);
    setTimeout(() => setItems(x => x.filter(i => i.id !== id)), t.tone === 'error' ? 7000 : 4000);
  }, []);
  return <ToastCtx.Provider value={push}>{children}{createPortal(<div className="toast-host" role="status" aria-live="polite">{items.map(t => <div key={t.id} className={`toast ${t.tone ?? ''}`}><span className="grow">{t.text}</span>{t.action && <button className="btn sm text" style={{ color: 'inherit' }} onClick={t.action.run}>{t.action.label}</button>}</div>)}</div>, document.body)}</ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);
export function useErrorToast() {
  const toast = useToast();
  return (e: unknown) => {
    // Out of AI credits: the credits dialog takes over (components/credits.tsx).
    if ((e as { code?: string })?.code === 'credits_exhausted') { window.dispatchEvent(new Event('cf:credits-out')); return; }
    toast({ text: e instanceof Error ? e.message : String(e), tone: 'error' });
  };
}

/* ---------- Segmented ---------- */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; label: string }) {
  return <div className="btn-group" role="group" aria-label={label}>{options.map(o => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.icon}{o.label}</button>)}</div>;
}
export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return <input id={id} type="checkbox" role="switch" className="switch" checked={checked} aria-label={label} onChange={e => onChange(e.target.checked)} />;
}
export function Meter({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  return <div className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}><i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} /></div>;
}
export function JobProgress({ job }: { job: { status: string; progress: string | null; error: string | null } | null | undefined }) {
  if (!job || job.status === 'succeeded' || job.status === 'cancelled') return null;
  if (job.status === 'failed') return <Notice tone="error" title="The last run failed.">{job.error}</Notice>;
  return <div className="stack sm" aria-live="polite"><div className="row small muted"><Spinner size={14} />{job.progress ?? 'Working'}</div><div className="progress indeterminate"><i /></div></div>;
}
