import { useState } from 'react';

/** Renders a generated store draft with its own brand look. A preview only: nothing here is live. */
export function StorePreview({ c, device, page = 'home' }: { c: any; device: 'desktop' | 'mobile'; page?: string }) {
  const pal = c.brand.palette;
  const [variant, setVariant] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(0);
  const price = c.product.priceCents === null ? 'Price not set' : new Intl.NumberFormat(undefined, { style: 'currency', currency: c.product.currency }).format(c.product.priceCents / 100);
  const narrow = device === 'mobile';
  const radius = c.style === 'soft' ? 18 : c.style === 'bold' ? 2 : 10;
  const font = `${c.brand.typography.body}, ui-sans-serif, system-ui, sans-serif`;
  const display = `${c.brand.typography.display}, ${font}`;
  const btn: React.CSSProperties = { background: pal.primary, color: pal.background, border: 0, borderRadius: radius, padding: '14px 22px', font: `600 15px ${font}`, cursor: 'default', width: narrow ? '100%' : undefined };
  const img = (src: string | null, alt: string, ratio = '1') => src ? <img src={src} alt={alt} style={{ width: '100%', aspectRatio: ratio, objectFit: 'cover', borderRadius: radius, background: pal.surface }} /> :
    <div style={{ width: '100%', aspectRatio: ratio, borderRadius: radius, background: pal.surface, display: 'grid', placeItems: 'center', color: pal.text, opacity: 0.6, font: `500 13px ${font}` }}>Add a product photo you have rights to</div>;
  const pad = narrow ? 18 : 40;
  if (page !== 'home') {
    const text: string = c.pages[page] ?? '';
    return (
      <div style={{ background: pal.background, color: pal.text, font: `400 15px/1.6 ${font}`, padding: pad, minHeight: 480 }}>
        <h1 style={{ font: `700 ${narrow ? 24 : 32}px/1.2 ${display}`, margin: '0 0 16px', textTransform: 'capitalize' }}>{page}</h1>
        <div style={{ whiteSpace: 'pre-wrap', maxWidth: 680 }}>{text}</div>
      </div>
    );
  }
  return (
    <div style={{ background: pal.background, color: pal.text, font: `400 15px/1.55 ${font}` }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `14px ${pad}px`, borderBottom: `1px solid ${pal.surface}` }}>
        <b style={{ font: `700 18px ${display}`, letterSpacing: '-0.01em' }}>{c.brand.name}</b>
        {!narrow && <nav style={{ display: 'flex', gap: 20, opacity: 0.8, fontSize: 14 }}><span>Shop</span><span>About</span><span>FAQ</span><span>Contact</span></nav>}
        <span style={{ fontSize: 14 }}>Cart (0)</span>
      </header>
      <section style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '1.1fr 1fr', gap: narrow ? 20 : 48, padding: `${narrow ? 20 : 48}px ${pad}px`, alignItems: 'center' }}>
        <div>{img(c.images.hero, c.product.title)}{c.images.gallery.length > 1 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 8 }}>{c.images.gallery.slice(0, 4).map((g: string, i: number) => <img key={i} src={g} alt="" style={{ aspectRatio: '1', objectFit: 'cover', borderRadius: radius / 2, width: '100%' }} />)}</div>}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <span style={{ fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase', color: pal.accent, fontWeight: 600 }}>{c.brand.tagline}</span>
          <h1 style={{ font: `${c.style === 'bold' ? 800 : 700} ${narrow ? 28 : 40}px/1.1 ${display}`, margin: 0, letterSpacing: '-0.02em' }}>{c.home.headline}</h1>
          <p style={{ margin: 0, opacity: 0.85, fontSize: narrow ? 15 : 17 }}>{c.home.subhead}</p>
          <div style={{ font: `700 24px ${display}` }}>{price}</div>
          {c.product.variants.map((v: any) => (
            <div key={v.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{v.name}</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{v.options.map((o: string) => <button key={o} type="button" onClick={() => setVariant(s => ({ ...s, [v.name]: o }))} style={{ padding: '8px 14px', borderRadius: radius, border: `1.5px solid ${(variant[v.name] ?? v.options[0]) === o ? pal.primary : pal.surface}`, background: 'transparent', color: pal.text, font: `500 14px ${font}`, cursor: 'pointer' }}>{o}</button>)}</div>
            </div>
          ))}
          <button type="button" style={btn}>{c.home.cta}</button>
        </div>
      </section>
      {c.product.benefits.length > 0 && (
        <section style={{ background: pal.surface, padding: `${narrow ? 28 : 48}px ${pad}px` }}>
          <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : `repeat(${Math.min(3, c.product.benefits.length)}, 1fr)`, gap: 24 }}>
            {c.product.benefits.map((b: any, i: number) => <div key={i}><b style={{ font: `700 17px ${display}` }}>{b.title}</b><p style={{ margin: '6px 0 0', opacity: 0.85 }}>{b.body}</p></div>)}
          </div>
        </section>
      )}
      <section style={{ padding: `${narrow ? 28 : 48}px ${pad}px`, display: 'grid', gridTemplateColumns: narrow ? '1fr' : '1fr 1fr', gap: 32 }}>
        <div>
          <h2 style={{ font: `700 22px ${display}`, margin: '0 0 12px' }}>About the product</h2>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap', opacity: 0.9 }}>{c.product.description}</p>
          {c.product.specs.length > 0 && <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', marginTop: 16, fontSize: 14 }}>{c.product.specs.flatMap((s: any, i: number) => [<dt key={`k${i}`} style={{ opacity: 0.7 }}>{s.label}</dt>, <dd key={`v${i}`} style={{ margin: 0 }}>{s.value}</dd>])}</dl>}
        </div>
        <div>
          <h2 style={{ font: `700 22px ${display}`, margin: '0 0 12px' }}>How it works</h2>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>{c.howItWorks.map((h: any, i: number) => <li key={i}><b>{h.title}.</b> <span style={{ opacity: 0.85 }}>{h.body}</span></li>)}</ol>
        </div>
      </section>
      {c.faq.length > 0 && (
        <section style={{ padding: `0 ${pad}px ${narrow ? 28 : 48}px` }}>
          <h2 style={{ font: `700 22px ${display}`, margin: '0 0 12px' }}>Questions</h2>
          {c.faq.map((f: any, i: number) => (
            <div key={i} style={{ borderTop: `1px solid ${pal.surface}` }}>
              <button type="button" onClick={() => setOpen(open === i ? null : i)} style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%', padding: '14px 0', fontWeight: 600 }} aria-expanded={open === i}>{f.q}<span aria-hidden>{open === i ? '–' : '+'}</span></button>
              {open === i && <p style={{ margin: '0 0 14px', opacity: 0.85 }}>{f.a}</p>}
            </div>
          ))}
        </section>
      )}
      <footer style={{ padding: `20px ${pad}px`, borderTop: `1px solid ${pal.surface}`, fontSize: 13, opacity: 0.7, display: 'flex', gap: 16, flexWrap: 'wrap' }}><span>© {c.brand.name}</span><span>Shipping</span><span>Returns</span><span>Privacy</span><span>Terms</span></footer>
    </div>
  );
}
