import type { ArtSpec } from './catalog.js';

/**
 * Original vector product illustrations for the fictional sample catalogue.
 * Drawn in code so the demo ships without third-party imagery.
 */

const esc = (s: string) => s.replace(/[^#a-zA-Z0-9]/g, '');

function product(kind: ArtSpec['kind'], c: string[]): string {
  const [base, main, accent] = c.map(esc);
  switch (kind) {
    case 'neckfan':
      return `
  <g transform="translate(200 215)">
    <ellipse cx="0" cy="120" rx="150" ry="18" fill="#000" opacity=".08"/>
    <path d="M-120 10 C-130 -90 130 -90 120 10" fill="none" stroke="${main}" stroke-width="44" stroke-linecap="round"/>
    <path d="M-120 10 C-130 -90 130 -90 120 10" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="10" stroke-linecap="round" transform="translate(0 -10)"/>
    <rect x="-150" y="-6" width="64" height="120" rx="30" fill="${main}"/>
    <rect x="86" y="-6" width="64" height="120" rx="30" fill="${main}"/>
    ${[0, 1, 2, 3, 4].map(i => `<rect x="-138" y="${10 + i * 18}" width="40" height="7" rx="3.5" fill="${base}" opacity=".85"/><rect x="98" y="${10 + i * 18}" width="40" height="7" rx="3.5" fill="${base}" opacity=".85"/>`).join('')}
    <circle cx="118" cy="-22" r="7" fill="${accent}"/>
  </g>`;
    case 'lamp':
      return `
  <circle cx="250" cy="150" r="105" fill="${accent}" opacity=".35"/>
  <circle cx="250" cy="150" r="72" fill="${main}" opacity=".85"/>
  <circle cx="250" cy="150" r="44" fill="${accent}"/>
  <g transform="translate(150 230)">
    <ellipse cx="0" cy="105" rx="80" ry="12" fill="#000" opacity=".2"/>
    <rect x="-6" y="0" width="12" height="96" rx="6" fill="#d9d4cc"/>
    <rect x="-46" y="92" width="92" height="14" rx="7" fill="#d9d4cc"/>
    <g transform="rotate(-28)">
      <rect x="-34" y="-50" width="68" height="62" rx="12" fill="#e8e3da"/>
      <circle cx="0" cy="-60" r="26" fill="${main}"/>
      <circle cx="0" cy="-60" r="15" fill="${accent}"/>
    </g>
  </g>`;
    case 'blender':
      return `
  <g transform="translate(200 210)">
    <ellipse cx="0" cy="140" rx="90" ry="14" fill="#000" opacity=".08"/>
    <rect x="-62" y="-120" width="124" height="190" rx="26" fill="#fff" opacity=".75" stroke="${main}" stroke-width="5"/>
    <path d="M-56 -20 Q0 -40 56 -20 L56 46 Q56 66 36 66 L-36 66 Q-56 66 -56 46 Z" fill="${accent}" opacity=".85"/>
    <circle cx="-24" cy="10" r="9" fill="#fff" opacity=".5"/><circle cx="16" cy="30" r="6" fill="#fff" opacity=".45"/>
    <rect x="-70" y="70" width="140" height="64" rx="18" fill="${main}"/>
    <circle cx="0" cy="102" r="13" fill="${base}"/>
    <rect x="-48" y="-150" width="96" height="34" rx="12" fill="${main}"/>
    <rect x="-16" y="-168" width="32" height="20" rx="8" fill="${main}"/>
  </g>`;
    case 'roller':
      return `
  <g transform="translate(200 220) rotate(-18)">
    <ellipse cx="10" cy="128" rx="130" ry="14" fill="#000" opacity=".08"/>
    <rect x="-120" y="-70" width="240" height="120" rx="58" fill="${main}"/>
    ${Array.from({ length: 9 }, (_, i) => `<path d="M${-96 + i * 24} -58 l0 96" stroke="#fff" stroke-opacity=".22" stroke-width="5" stroke-linecap="round"/>`).join('')}
    <rect x="-130" y="-34" width="34" height="48" rx="10" fill="${accent}"/>
    <rect x="96" y="-34" width="34" height="48" rx="10" fill="${accent}"/>
    <path d="M0 50 L0 120" stroke="${accent}" stroke-width="30" stroke-linecap="round"/>
    <rect x="-14" y="82" width="28" height="10" rx="5" fill="${base}"/>
  </g>`;
    default:
      return `<circle cx="200" cy="200" r="90" fill="${main}"/>`;
  }
}

export function sampleArt(spec: ArtSpec, bg: string, opts: { label?: string; w?: number; h?: number } = {}): string {
  const w = opts.w ?? 400, h = opts.h ?? 400;
  const scale = Math.min(w, h) / 400;
  const dx = (w - 400 * scale) / 2, dy = (h - 400 * scale) / 2;
  const label = opts.label ? `<g><rect x="16" y="${h - 46}" width="${Math.min(w - 32, 14 + opts.label.length * 8.6)}" height="30" rx="15" fill="#fff" opacity=".9"/><text x="30" y="${h - 26}" font-family="Inter, system-ui, sans-serif" font-size="14" font-weight="600" fill="#1c1b1f">${opts.label.replace(/[<&>"]/g, '')}</text></g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Illustration (sample data)">
  <rect width="${w}" height="${h}" fill="${esc(bg)}"/>
  <circle cx="${w * 0.82}" cy="${h * 0.16}" r="${Math.min(w, h) * 0.22}" fill="#fff" opacity=".18"/>
  <g transform="translate(${dx} ${dy}) scale(${scale})">${product(spec.kind, spec.colors)}</g>
  ${label}
</svg>`;
}
