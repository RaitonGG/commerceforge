import type { AppCtx } from '../context.js';
import { HttpError } from '../http/errors.js';
import { json } from '../db/db.js';
import type { GenContext } from '../generators/context.js';
import type { SupplierOffer } from '../core/suppliers.js';
import { product, selection, economicsInputs, type ProjectRow } from './projects.js';
import type { AdRow } from './discover.js';
import type { StoreContent } from '../generators/schemas.js';

/** Assemble everything the earlier stages hold into the generator context. */
export function genContext(ctx: AppCtx, p: ProjectRow, seed = Date.now() % 100000): GenContext {
  const prod = product(p);
  if (!prod) throw new HttpError(409, 'Choose a product in Discover first.');
  const sel = selection(ctx, p.id);
  const offerRow = sel?.primary_offer_id ? ctx.db.get<{ data: string }>('SELECT data FROM supplier_offers WHERE id = ?', sel.primary_offer_id) : undefined;
  const offer = offerRow ? json<SupplierOffer>(offerRow.data, {} as SupplierOffer) : null;
  const econ = economicsInputs(ctx, p.id);
  const refs = ctx.db.all<AdRow>(`SELECT a.* FROM ads a JOIN project_ads pa ON pa.ad_id = a.id WHERE pa.project_id = ? AND pa.role = 'reference'`, p.id);
  const store = ctx.db.get<{ content: string }>('SELECT v.content FROM stores s JOIN store_versions v ON v.project_id = s.project_id AND v.version = COALESCE(s.approved_version, s.current_version) WHERE s.project_id = ?', p.id);
  const storeContent = store ? json<StoreContent>(store.content, {} as StoreContent) : null;
  // Reference-ad media belongs to other advertisers and is never reused as store or ad imagery.
  // Only the fictional sample art (sample projects), the supplier's listing image and the user's uploads are used.
  const images = [...new Set([...(offer?.imageUrl ? [offer.imageUrl] : []), ...(p.is_sample ? prod.imageUrls : [])])];
  const uploaded = ctx.db.all<{ id: string }>(`SELECT id FROM assets WHERE project_id = ? AND kind = 'product_image' ORDER BY created_at`, p.id).map(a => `/api/assets/${a.id}/file`);
  const published = ctx.db.get<{ published: string | null }>('SELECT published FROM stores WHERE project_id = ?', p.id);
  return {
    product: { name: prod.name, category: prod.category, keywords: prod.keywords, attributes: prod.attributes, notes: prod.notes },
    supplier: offer ? { title: offer.title, variants: offer.variants ?? [], deliveryDays: offer.deliveryDays, returns: offer.returns, shipsFrom: null } : null,
    priceCents: econ?.inputs.priceCents ?? null,
    currency: p.currency,
    market: p.market,
    referenceAds: refs.map(r => ({ id: r.id, platform: r.platform, headline: r.headline, body: r.body, cta: r.cta, format: r.format ?? 'unknown', durationS: r.duration_s, advertiser: r.advertiser })),
    images: [...uploaded, ...images].slice(0, 12),
    brand: storeContent?.brand ? { name: storeContent.brand.name, palette: storeContent.brand.palette, voice: storeContent.brand.voice, tagline: storeContent.brand.tagline } : null,
    storeUrl: json<{ url?: string }>(published?.published, {}).url ?? null,
    seed,
  };
}
