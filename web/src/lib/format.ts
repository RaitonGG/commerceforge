export function money(cents: number | null | undefined, currency = 'USD', opts: { whole?: boolean } = {}) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: opts.whole ? 0 : 2, maximumFractionDigits: opts.whole ? 0 : 2 }).format(cents / 100);
}
export const pctBps = (bps: number | null | undefined, digits = 1) => bps === null || bps === undefined ? '—' : `${(bps / 100).toFixed(digits)}%`;
export const num = (n: number | null | undefined) => n === null || n === undefined ? '—' : new Intl.NumberFormat().format(n);
export function compact(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}
export function ago(iso: string | null | undefined) {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}
export const date = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
export const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
export function newKey() { return `pub-${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(2)).join('')}`; }
