/**
 * The five-stage pipeline. Stage status is derived from what the project holds,
 * so it can never drift from the data. Downstream outputs record the upstream
 * hash they were built from (`basedOn`); a mismatch marks them stale with a
 * reason, and nothing is regenerated or overwritten automatically.
 */

export const STAGES = ['discover', 'source', 'build', 'create', 'launch'] as const;
export type StageId = (typeof STAGES)[number];

export type StageStatus =
  | 'not_started' | 'ready' | 'processing' | 'needs_input' | 'review'
  | 'approved' | 'completed' | 'blocked' | 'failed';

export interface StageView {
  id: StageId;
  label: string;
  objective: string;
  status: StageStatus;
  summary: string;
  stale: string[];
  missing: string[];
}

export interface PipelineSnapshot {
  hasProduct: boolean;
  productName: string | null;
  referenceAds: number;
  productHash: string | null;
  source: { offers: number; primary: boolean; selectionHash: string | null; economicsComplete: boolean; economicsBasedOn: string | null; priceCents?: number | null; currency?: string | null; breakEvenRoas?: number | null; assumed?: boolean; };
  build: { versions: number; approved: boolean; basedOn: string | null; expectedBasis: string | null; published: boolean; };
  create: { concepts: number; approved: number; staleConcepts: number; };
  launch: { campaigns: number; ready: number; authorized: number; live: number; failed: number; staleCampaigns: number; };
  jobs: Partial<Record<StageId, 'running' | 'failed'>>;
}

const META: Record<StageId, { label: string; objective: string }> = {
  discover: { label: 'Discover', objective: 'Find a product with real ad evidence and save reference ads.' },
  source: { label: 'Source', objective: 'Match suppliers, compare offers and check the unit economics.' },
  build: { label: 'Build', objective: 'Generate a store draft from the product and supplier.' },
  create: { label: 'Create', objective: 'Turn the product and reference ads into original ad creatives.' },
  launch: { label: 'Launch', objective: 'Prepare campaigns and publish only what you authorize.' },
};

export function derivePipeline(s: PipelineSnapshot): StageView[] {
  const view = (id: StageId, status: StageStatus, summary: string, stale: string[] = [], missing: string[] = []): StageView =>
    ({ id, ...META[id], status: s.jobs[id] === 'running' ? 'processing' : s.jobs[id] === 'failed' && status !== 'completed' ? 'failed' : status, summary, stale, missing });

  const discoverDone = s.hasProduct && s.referenceAds > 0;
  const discover = view('discover',
    discoverDone ? 'completed' : s.hasProduct ? 'needs_input' : 'ready',
    discoverDone ? `${s.productName} · ${s.referenceAds} reference ad${s.referenceAds === 1 ? '' : 's'}` : s.hasProduct ? 'Save at least one reference ad.' : 'Search ads or open a product group.',
    [], discoverDone ? [] : [s.hasProduct ? 'Reference ads' : 'Product'].filter(Boolean));

  const srcStale: string[] = [];
  if (s.source.economicsComplete && s.source.economicsBasedOn && s.source.selectionHash && s.source.economicsBasedOn !== s.source.selectionHash) {
    srcStale.push('Supplier changed since the economics were last saved. Check cost and shipping.');
  }
  const sourceDone = s.source.primary && s.source.economicsComplete;
  const source = !discoverDone
    ? view('source', 'blocked', 'Finish Discover first.', [], ['Product from Discover'])
    : view('source',
      sourceDone ? (srcStale.length || s.source.assumed ? 'review' : 'completed') : s.source.offers > 0 ? (s.source.primary ? 'needs_input' : 'review') : 'ready',
      sourceDone ? (s.source.priceCents != null && s.source.currency ? `Sells at ${(s.source.priceCents / 100).toFixed(2)} ${s.source.currency}${s.source.breakEvenRoas != null ? `, break-even ROAS ${s.source.breakEvenRoas.toFixed(2)}` : ', no profit at this price'}${s.source.assumed ? '. Price and fees are assumed: confirm them in the calculator' : ''}.` : 'Primary supplier chosen, economics complete.') : s.source.offers > 0 ? (s.source.primary ? 'Complete the unit economics.' : `${s.source.offers} offers to compare.`) : 'Find suppliers for this product.',
      srcStale, sourceDone ? [] : [!s.source.primary ? 'Primary supplier' : '', !s.source.economicsComplete ? 'Complete economics' : ''].filter(Boolean));

  const buildStale: string[] = [];
  if (s.build.versions > 0 && s.build.basedOn && s.build.expectedBasis && s.build.basedOn !== s.build.expectedBasis) {
    buildStale.push('Product, supplier or price changed since this store draft. Review copy, prices and shipping details.');
  }
  const build = !s.source.primary
    ? view('build', 'blocked', 'Choose a primary supplier first.', [], ['Primary supplier'])
    : view('build',
      s.build.published ? 'completed' : s.build.approved ? (buildStale.length ? 'review' : 'approved') : s.build.versions > 0 ? 'review' : 'ready',
      s.build.published ? 'Published to Shopify.' : s.build.approved ? 'Store draft approved.' : s.build.versions > 0 ? `Draft v${s.build.versions} ready for review.` : 'Generate the store draft.',
      buildStale);

  const createStale = s.create.staleConcepts > 0 ? [`${s.create.staleConcepts} concept${s.create.staleConcepts === 1 ? '' : 's'} built on an older product or brand.`] : [];
  const create = !discoverDone
    ? view('create', 'blocked', 'Finish Discover first.', [], ['Product and reference ads'])
    : view('create',
      s.create.approved > 0 ? (createStale.length ? 'review' : 'approved') : s.create.concepts > 0 ? 'review' : 'ready',
      s.create.approved > 0 ? `${s.create.approved} approved creative${s.create.approved === 1 ? '' : 's'}.` : s.create.concepts > 0 ? `${s.create.concepts} concepts to review.` : 'Generate ad concepts.',
      createStale);

  const launchStale = s.launch.staleCampaigns > 0 ? [`${s.launch.staleCampaigns} campaign draft${s.launch.staleCampaigns === 1 ? '' : 's'} use outdated creatives, price or store URL.`] : [];
  const launch = s.create.approved === 0
    ? view('launch', 'blocked', 'Approve at least one creative first.', [], ['Approved creative'])
    : view('launch',
      s.launch.live > 0 ? 'completed' : s.launch.failed > 0 ? 'failed' : s.launch.authorized > 0 ? 'approved' : s.launch.campaigns > 0 ? 'needs_input' : 'ready',
      s.launch.live > 0 ? `${s.launch.live} live campaign${s.launch.live === 1 ? '' : 's'}.` : s.launch.authorized > 0 ? 'Authorized and ready to publish.' : s.launch.campaigns > 0 ? 'Review and authorize the campaign draft.' : 'Prepare a campaign draft.',
      launchStale);

  return [discover, source, build, create, launch];
}

/** The stage a user should look at next. */
export function nextStage(stages: StageView[]): StageId {
  const open = stages.find(s => !['completed', 'approved'].includes(s.status) && s.status !== 'blocked');
  return (open ?? stages.find(s => s.stale.length) ?? stages[stages.length - 1]).id;
}
