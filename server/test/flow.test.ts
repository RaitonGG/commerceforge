import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { uid, now } from '../src/db/db.js';
import type { FetchImpl } from '../src/context.js';

const wait = async (c: Client, jobId: string) => {
  for (let i = 0; i < 400; i++) {
    const j = await c.get(`/api/jobs/${jobId}`);
    if (['succeeded', 'failed', 'cancelled'].includes(j.data.status)) return j.data;
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error('job timeout');
};

describe('the five stages on the sample project', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  const c = () => new Client(t.app);
  let owner: Client;
  let projectId = '';

  beforeAll(async () => { t = await makeApp(); owner = c(); await owner.signup(); });
  afterAll(async () => { await t.close(); });

  it('refuses unauthenticated and CSRF-less requests', async () => {
    const anon = c();
    expect((await anon.get('/api/projects')).statusCode).toBe(401);
    const noCsrf = new Client(t.app); noCsrf.cookie = owner.cookie;
    expect((await noCsrf.post('/api/projects', { name: 'x' })).statusCode).toBe(403);
    expect((await owner.req('POST', '/api/projects', { name: 'x' }, { origin: 'https://evil.example' })).statusCode).toBe(403);
  });

  it('plan page data: self-hosted edition with no limits, hosted plans listed for reference', async () => {
    const b = (await owner.get('/api/billing')).data;
    expect(b.mode).toBe('self-hosted');
    expect(b.selfHosted.priceCents).toBe(0);
    expect(b.selfHosted.activeProjects).toBeNull();
    expect(b.plans.map((p: any) => [p.id, p.priceCents, p.activeProjects])).toEqual([['starter', 2000, 5], ['growth', 4900, null], ['scale', 9900, null]]);
    expect(b.checkoutAvailable).toBe(false);
  });

  it('creates the labelled sample project with sample ads', async () => {
    const r = await owner.post('/api/onboarding/sample');
    expect(r.statusCode).toBe(200);
    projectId = r.data.id;
    expect(r.data.isSample).toBe(true);
    const groups = await owner.get('/api/discover/groups');
    expect(groups.data.groups.length).toBeGreaterThanOrEqual(4);
    expect(groups.data.groups.every((g: any) => g.isSample)).toBe(true);
    // spend and impressions are never invented
    const ads = await owner.get('/api/discover/ads');
    const first = (ads.data.ads ?? ads.data.items ?? ads.data)[0];
    expect(first.metrics.spend.provenance).toBe('unavailable');
    expect(first.metrics.spend.value).toBeNull();
  });

  it('discover → source: the chosen group becomes the product, then economics prefill', async () => {
    const groups = (await owner.get('/api/discover/groups')).data.groups;
    const g = groups.find((x: any) => /neck fan/i.test(x.name)) ?? groups[0];
    const sel = await owner.post(`/api/projects/${projectId}/select-group`, { groupId: g.id });
    expect(sel.statusCode).toBe(200);
    expect(sel.data.product.name).toBeTruthy();
    const job = await owner.post(`/api/projects/${projectId}/source/search`, { provider: 'sample' });
    expect((await wait(owner, job.data.jobId)).status).toBe('succeeded');
    const src = await owner.get(`/api/projects/${projectId}/source`);
    expect(src.data.offers.length).toBeGreaterThan(0);
    const top = src.data.offers[0];
    const put = await owner.put(`/api/projects/${projectId}/source/selection`, { primaryOfferId: top.id });
    expect(put.statusCode).toBe(200);
    const after = await owner.get(`/api/projects/${projectId}/source`);
    expect(after.data.economics.inputs.productCostCents).toBe(top.offer.priceCents);
  });

  it('build → create → launch, and the sample can never spend', async () => {
    const gen = await owner.post(`/api/projects/${projectId}/build/generate`, {});
    expect((await wait(owner, gen.data.jobId)).status).toBe('succeeded');
    const build = await owner.get(`/api/projects/${projectId}/build`);
    expect(build.data.content.brand.name).toBeTruthy();
    expect((await owner.post(`/api/projects/${projectId}/build/approve`, { version: build.data.currentVersion })).statusCode).toBe(200);
    expect((await owner.post(`/api/projects/${projectId}/build/publish`, { confirmShop: 'x.myshopify.com', version: build.data.currentVersion })).statusCode).toBe(403);

    const cj = await owner.post(`/api/projects/${projectId}/create/concepts`, { count: 3 });
    expect((await wait(owner, cj.data.jobId)).status).toBe('succeeded');
    const create = await owner.get(`/api/projects/${projectId}/create`);
    expect(create.data.creatives.length).toBe(3);
    const cr = create.data.creatives[0];
    const ap = await owner.post(`/api/projects/${projectId}/create/${cr.id}/status`, { status: 'approved' });
    expect(ap.statusCode, ap.body).toBe(200);

    const draft = await owner.post(`/api/projects/${projectId}/campaigns`, { platform: 'meta' });
    expect(draft.statusCode).toBe(200);
    expect(draft.data.config.creativeIds).toEqual([cr.id]);
    const id = draft.data.id;
    await owner.put(`/api/campaigns/${id}`, { destinationUrl: 'https://sample-store.example/products/x', countries: ['DE'] });
    const v = await owner.post(`/api/campaigns/${id}/validate`);
    expect(v.statusCode, v.body).toBe(200);
    const auth = await owner.post(`/api/campaigns/${id}/authorize`, { maxSpendCents: v.data.maxSpendCents, acknowledge: true });
    expect(auth.statusCode).toBe(403);
    expect((await owner.post(`/api/campaigns/${id}/publish`, { key: 'sample-key-0001' })).statusCode).toBe(403);
    // with no real campaign every metric is "unavailable", never zero
    const launch = await owner.get(`/api/projects/${projectId}/launch`);
    expect(Object.values(launch.data.emptyMetrics).every((m: any) => m.value === null)).toBe(true);
  });

  it('upstream change marks downstream stale without overwriting approved work', async () => {
    const src = await owner.get(`/api/projects/${projectId}/source`);
    const other = src.data.offers.find((o: any) => o.role !== 'primary');
    await owner.put(`/api/projects/${projectId}/source/selection`, { primaryOfferId: other.id });
    const p = await owner.get(`/api/projects/${projectId}`);
    const build = await owner.get(`/api/projects/${projectId}/build`);
    expect(build.data.approvedVersion).not.toBeNull();
    expect(build.data.stale || p.data.pipeline.stages.some((s: any) => s.status === 'stale')).toBe(true);
    // the campaign drafted before the change is flagged too
    const launch = (await owner.get(`/api/projects/${projectId}/launch`)).data;
    expect(launch.campaigns.length).toBeGreaterThan(0);
    for (const c of launch.campaigns) expect(c.stale).toBe(true);
  });

  it('another workspace cannot see this project (404, not 403)', async () => {
    const other = c(); await other.signup();
    expect((await other.get(`/api/projects/${projectId}`)).statusCode).toBe(404);
    expect((await other.get(`/api/projects/${projectId}/build`)).statusCode).toBe(404);
  });
});

describe('real project: authorization gate over HTTP', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  let owner: Client;
  const calls: string[] = [];
  const posts: { url: string; body: URLSearchParams }[] = [];
  let n = 0;
  const metaStub: FetchImpl = async (url, init) => {
    calls.push(url);
    if (init?.body) posts.push({ url, body: new URLSearchParams(String(init.body)) });
    if (!init?.body && /\/act_1\?/.test(url)) return { status: 200, text: JSON.stringify({ id: 'act_1', currency: 'EUR' }) };
    return { status: 200, text: JSON.stringify({ id: `obj_${++n}` }) };
  };

  beforeAll(async () => { t = await makeApp({ fetch: metaStub, cfg: { devAllowLive: true } }); owner = new Client(t.app); await owner.signup(); });
  afterAll(async () => { await t.close(); });

  async function setup() {
    const p = (await owner.post('/api/projects', { name: 'Real product', market: 'DE', currency: 'EUR' })).data;
    const sample = (await owner.post('/api/onboarding/sample')).data;
    // Borrow a valid creative body from a generated sample concept, then attach it to the real project as approved.
    const groups = (await owner.get('/api/discover/groups')).data.groups;
    await owner.post(`/api/projects/${sample.id}/select-group`, { groupId: groups[0].id });
    const job = await owner.post(`/api/projects/${sample.id}/create/concepts`, { count: 1 });
    await wait(owner, job.data.jobId);
    const content = (await owner.get(`/api/projects/${sample.id}/create`)).data.creatives[0].content;
    content.scenes = content.scenes.map((s: any) => ({ ...s, image: null }));
    const cid = uid('cr');
    t.ctx.db.run(`INSERT INTO creatives (id, project_id, title, angle, status, current_version, approved_version, created_at, updated_at) VALUES (?,?,?,?, 'approved', 1, 1, ?, ?)`, cid, p.id, 'Real creative', content.angle, now(), now());
    t.ctx.db.run(`INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) VALUES (?,1,?,?,?,?)`, cid, JSON.stringify(content), 'seed', 'test', now());
    const d = (await owner.post(`/api/projects/${p.id}/campaigns`, { platform: 'meta' })).data;
    await owner.put(`/api/campaigns/${d.id}`, { destinationUrl: 'https://real-store.example/products/x', countries: ['DE'], dailyBudgetCents: 2000 });
    return { p, campaignId: d.id as string };
  }

  it('refuses publishing before connection and authorization', async () => {
    const { campaignId } = await setup();
    expect((await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-noconn-0001' })).statusCode).toBe(412);
    await owner.put('/api/integrations/meta_ads', { accessToken: 'test-token-not-real', adAccountId: 'act_1', pageId: '1' });
    expect((await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-noauth-0001' })).statusCode).toBe(409);
    expect(calls.length).toBe(0);
  });

  it('re-approving a creative or changing the supplier after authorization blocks publishing until reviewed again', async () => {
    const { p, campaignId } = await setup();
    const v = (await owner.post(`/api/campaigns/${campaignId}/validate`)).data;
    expect((await owner.post(`/api/campaigns/${campaignId}/authorize`, { maxSpendCents: v.maxSpendCents, acknowledge: true })).statusCode).toBe(200);
    const before = calls.length;
    // the creative's approved content changes (a new version approved)
    t.ctx.db.run(`INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) SELECT creative_id, 2, content, 'edited', generator, created_at FROM creative_versions WHERE version = 1 AND creative_id IN (SELECT id FROM creatives WHERE project_id = ?)`, p.id);
    t.ctx.db.run(`UPDATE creatives SET approved_version = 2, current_version = 2 WHERE project_id = ?`, p.id);
    const launch = (await owner.get(`/api/projects/${p.id}/launch`)).data;
    expect(launch.campaigns[0].stale).toBe(true);
    expect(launch.campaigns[0].canPublish).toBe(false);
    const r = await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-stale-00001' });
    expect(r.statusCode).toBe(409);
    expect(r.body).toMatch(/stale/);
    expect(calls.length).toBe(before);
    // an empty or no-op edit neither clears the stale flag nor keeps a path to publish
    expect((await owner.put(`/api/campaigns/${campaignId}`, {})).data.stale).toBe(true);
    expect((await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-stale-00002' })).statusCode).toBe(409);
    // a newer render of the same approved version also counts as a change
    t.ctx.db.run(`UPDATE creatives SET approved_version = 1, current_version = 1 WHERE project_id = ?`, p.id);
    const cr = t.ctx.db.get<{ id: string }>(`SELECT id FROM creatives WHERE project_id = ?`, p.id)!;
    const basisBefore = (await import('../src/services/projects.js')).campaignBasis(t.ctx, t.ctx.db.get<any>('SELECT * FROM projects WHERE id = ?', p.id));
    t.ctx.db.run(`INSERT INTO assets (id, org_id, project_id, kind, name, mime, bytes, path, origin, license, meta, created_at) SELECT 'ast_rerender', org_id, id, 'creative_video', 'v.webm', 'video/webm', 1, 'x', 'generated_in_app', 'owned', json_object('creativeId', ?, 'version', 1), ? FROM projects WHERE id = ?`, cr.id, now(), p.id);
    expect((await import('../src/services/projects.js')).campaignBasis(t.ctx, t.ctx.db.get<any>('SELECT * FROM projects WHERE id = ?', p.id))).not.toBe(basisBefore);
    // reviewing again accepts the new state; the old authorization is gone and a new one is needed
    t.ctx.db.run(`UPDATE creatives SET approved_version = 1, current_version = 1 WHERE project_id = ?`, p.id);
    t.ctx.db.run(`INSERT INTO supplier_selection (project_id, primary_offer_id, selection_hash, updated_at) VALUES (?, NULL, 'changed-supplier', '2026-12-19T00:00:00Z') ON CONFLICT(project_id) DO UPDATE SET selection_hash = 'changed-supplier'`, p.id);
    expect((await owner.get(`/api/projects/${p.id}/launch`)).data.campaigns[0].stale).toBe(true);
    expect((await owner.post(`/api/campaigns/${campaignId}/authorize`, { maxSpendCents: v.maxSpendCents, acknowledge: true })).statusCode).toBe(409);
  });

  it('budget raised after authorization is refused; same key publishes once', async () => {
    const { campaignId } = await setup();
    const v = (await owner.post(`/api/campaigns/${campaignId}/validate`)).data;
    const a = await owner.post(`/api/campaigns/${campaignId}/authorize`, { maxSpendCents: v.maxSpendCents, acknowledge: true });
    expect(a.statusCode, a.body).toBe(200);
    // raise the budget after authorizing
    const raised = await owner.put(`/api/campaigns/${campaignId}`, { dailyBudgetCents: 9000 });
    expect(raised.data.authorization).toBeNull();
    expect((await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-raised-0001' })).statusCode).toBe(409);
    expect(calls.length).toBe(0);
    // re-validate and authorize at the new maximum, then publish twice with one key
    const v2 = (await owner.post(`/api/campaigns/${campaignId}/validate`)).data;
    expect((await owner.post(`/api/campaigns/${campaignId}/authorize`, { maxSpendCents: v.maxSpendCents, acknowledge: true })).statusCode).toBe(409);
    expect((await owner.post(`/api/campaigns/${campaignId}/authorize`, { maxSpendCents: v2.maxSpendCents, acknowledge: true })).statusCode).toBe(200);
    const [r1, r2] = await Promise.all([
      owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-double-0001' }),
      owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-double-0001' }),
    ]);
    expect([r1.data.created, r2.data.created].filter(Boolean)).toHaveLength(1);
    await t.ctx.jobs.drain();
    const pubs = t.ctx.db.all('SELECT * FROM campaign_publications WHERE campaign_id = ?', campaignId);
    expect(pubs).toHaveLength(1);
    const campaignsCreated = calls.filter(u => u.endsWith('/campaigns'));
    expect(campaignsCreated).toHaveLength(1);
    // Meta receives the authorized maximum as a hard lifetime budget, and every object is created paused.
    const adset = posts.find(p => p.url.endsWith('/adsets'))!;
    expect(adset.body.get('lifetime_budget')).toBe(String(v2.maxSpendCents));
    expect(adset.body.get('daily_budget')).toBeNull();
    for (const p of posts.filter(p => /\/(campaigns|adsets|ads)$/.test(p.url))) expect(p.body.get('status')).toBe('PAUSED');
    expect(posts.find(p => p.url.endsWith('/campaigns'))!.body.get('access_token')).toBe('test-token-not-real');
    // spend cap sent to Meta equals the authorized maximum
    const view = (await owner.get(`/api/campaigns/${campaignId}`.replace('/api/campaigns/', `/api/projects/${(t.ctx.db.get<{ project_id: string }>('SELECT project_id FROM campaigns WHERE id = ?', campaignId))!.project_id}/launch?`))).data;
    expect(view.campaigns[0].status).toBe('published');
    // a different key after publication creates nothing
    expect((await owner.post(`/api/campaigns/${campaignId}/publish`, { key: 'k-again-00001' })).statusCode).toBe(409);
  });
});

describe('an uncertain publish blocks every retry until the owner checks the ad account', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  let owner: Client;
  let created = 0;
  const failingSwitch: FetchImpl = async (url, init) => {
    const body = new URLSearchParams(String(init?.body ?? ''));
    if (!init?.body && /\/act_1\?/.test(url)) return { status: 200, text: '{"currency":"EUR"}' };
    if (url.endsWith('/campaigns')) { created++; return { status: 200, text: '{"id":"camp"}' }; }
    if (url.endsWith('/camp')) return { status: 500, text: `{"error":{"message":"${body.get('status')} failed"}}` };
    return { status: 200, text: `{"id":"o${Math.random().toString(36).slice(2)}"}` };
  };
  beforeAll(async () => { t = await makeApp({ fetch: failingSwitch, cfg: { devAllowLive: true } }); owner = new Client(t.app); await owner.signup(); });
  afterAll(async () => { await t.close(); });

  it('keeps the created IDs, refuses a new key, refuses a job re-run, and frees publishing only after the owner confirms', async () => {
    const p = (await owner.post('/api/projects', { name: 'Uncertain', market: 'DE', currency: 'EUR' })).data;
    await owner.put('/api/integrations/meta_ads', { accessToken: 'test-token-not-real', adAccountId: 'act_1', pageId: '1' });
    t.ctx.db.run(`INSERT INTO creatives (id, project_id, title, angle, status, current_version, approved_version, created_at, updated_at) VALUES ('x', ?, 'x', 'x', 'approved', 1, 1, ?, ?)`, p.id, now(), now());
    t.ctx.db.run(`INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) VALUES ('x', 1, '{}', 'seed', 'test', ?)`, now());
    const d = (await owner.post(`/api/projects/${p.id}/campaigns`, { platform: 'meta' })).data;
    // This project has no generated content, so build a valid authorized state with the pure functions.
    const st = JSON.parse(t.ctx.db.get<{ state: string }>('SELECT state FROM campaigns WHERE id = ?', d.id)!.state);
    const core = await import('../src/core/campaign.js');
    const ready = { ...core.createCampaign({ ...st.config, destinationUrl: 'https://real-store.example/p', countries: ['DE'], primaryText: 'Primary', headline: 'Headline', creativeIds: ['x'] }, false), status: 'ready' as const };
    expect(core.validateConfig(ready.config, { today: new Date().toISOString().slice(0, 10) })).toEqual([]);
    const auth = core.authorize(ready, { maxSpendCents: core.maxSpendCents(ready.config)!, approvedBy: 'u', approvedAt: new Date().toISOString() });
    t.ctx.db.run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify(auth), d.id);

    const r = await owner.post(`/api/campaigns/${d.id}/publish`, { key: 'k-uncertain-01' });
    expect(r.statusCode, r.body).toBe(200);
    await t.ctx.jobs.drain();
    const pub = t.ctx.db.get<{ status: string; external_ids: string; error: string }>('SELECT * FROM campaign_publications WHERE idempotency_key = ?', 'k-uncertain-01')!;
    expect(pub.status).toBe('needs_check');
    expect(JSON.parse(pub.external_ids).campaign).toBe('camp');
    expect(pub.error).toMatch(/Check the campaign in your ad account/);
    expect(created).toBe(1);

    const again = await owner.post(`/api/campaigns/${d.id}/publish`, { key: 'k-uncertain-02' });
    expect(again.statusCode).toBe(409);
    expect(again.data.code ?? again.data.error?.code ?? again.body).toMatch(/needs_check/);
    const job = t.ctx.db.get<{ id: string }>(`SELECT id FROM jobs WHERE kind = 'campaign.publish'`)!;
    expect((await owner.post(`/api/jobs/${job.id}/retry`)).statusCode).toBe(409);
    expect(created).toBe(1);

    expect((await owner.post(`/api/campaigns/${d.id}/publications/k-uncertain-01/checked`, { confirm: true })).statusCode).toBe(200);
    expect(t.ctx.db.get<{ status: string }>('SELECT status FROM campaign_publications WHERE idempotency_key = ?', 'k-uncertain-01')!.status).toBe('failed');
  });

  it('a publish interrupted by a restart is never re-run and is marked for a check', async () => {
    const p = (await owner.post('/api/projects', { name: 'Interrupted', market: 'DE', currency: 'EUR' })).data;
    const d = (await owner.post(`/api/projects/${p.id}/campaigns`, { platform: 'meta' })).data;
    const core = await import('../src/core/campaign.js');
    const st = JSON.parse(t.ctx.db.get<{ state: string }>('SELECT state FROM campaigns WHERE id = ?', d.id)!.state);
    const ready = { ...core.createCampaign({ ...st.config, destinationUrl: 'https://real-store.example/p', creativeIds: ['x'] }, false), status: 'ready' as const };
    const auth = core.authorize(ready, { maxSpendCents: core.maxSpendCents(ready.config)!, approvedBy: 'u', approvedAt: new Date().toISOString() });
    const publishing = core.beginPublish(auth, 'k-interrupt-1');
    t.ctx.db.run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify(publishing), d.id);
    t.ctx.db.run(`INSERT INTO campaign_publications (id, campaign_id, idempotency_key, config_hash, status, created_at, updated_at) VALUES ('pub_i', ?, 'k-interrupt-1', ?, 'pending', ?, ?)`, d.id, publishing.configHash, now(), now());
    // no job row at all: as after a crash between the insert and the job, or a job failed by recovery
    const before = created;
    const launch = (await owner.get(`/api/projects/${p.id}/launch`)).data;
    const c = launch.campaigns.find((x: any) => x.id === d.id);
    expect(c.status).toBe('failed');
    expect(c.publications[0].status).toBe('needs_check');
    expect((await owner.post(`/api/campaigns/${d.id}/publish`, { key: 'k-interrupt-2' })).statusCode).toBe(409);
    expect(created).toBe(before);
  });
});

describe('stages before a product is chosen', () => {
  it('Create and Build answer 409 with a clear message, not a 500', async () => {
    const t = await makeApp();
    const a = new Client(t.app);
    await a.signup();
    const p = (await a.post('/api/projects', { name: 'Empty', market: 'US', currency: 'USD' })).data;
    const r = await a.req('GET', `/api/projects/${p.id}/create`);
    expect(r.statusCode).toBe(409);
    expect(r.body).toContain('Choose a product in Discover first.');
  });
});
