/**
 * Append-only migrations. Never edit a shipped migration; add a new one.
 * Every tenant-owned table carries org_id so queries can always scope by tenant.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'foundation',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_instance_admin INTEGER NOT NULL DEFAULT 0,
  prefs TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE orgs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plan_id TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE memberships (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id)
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  is_sample INTEGER NOT NULL DEFAULT 0,
  product TEXT NOT NULL DEFAULT '{}',
  product_hash TEXT,
  market TEXT NOT NULL DEFAULT 'US',
  currency TEXT NOT NULL DEFAULT 'USD',
  stage_meta TEXT NOT NULL DEFAULT '{}',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX projects_org ON projects(org_id, status, updated_at);

CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  at TEXT NOT NULL
);
CREATE INDEX activity_org ON activity(org_id, at);
CREATE INDEX activity_project ON activity(project_id, at);

-- Stage 1 -------------------------------------------------------------------
CREATE TABLE ads (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  advertiser TEXT,
  advertiser_url TEXT,
  body TEXT,
  headline TEXT,
  cta TEXT,
  format TEXT,
  duration_s REAL,
  landing_url TEXT,
  landing_domain TEXT,
  source_url TEXT,
  media TEXT NOT NULL DEFAULT '[]',
  countries TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '[]',
  platform_start TEXT,
  platform_end TEXT,
  active INTEGER,
  metrics TEXT NOT NULL DEFAULT '{}',
  first_observed TEXT NOT NULL,
  last_observed TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  raw TEXT,
  UNIQUE (org_id, provider, external_id)
);
CREATE INDEX ads_org ON ads(org_id, last_observed);
CREATE INDEX ads_domain ON ads(org_id, landing_domain);

CREATE TABLE ad_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  observed_at TEXT NOT NULL,
  active INTEGER,
  metrics TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX ad_obs_ad ON ad_observations(ad_id, observed_at);

CREATE TABLE product_groups (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  group_key TEXT NOT NULL,
  name TEXT NOT NULL,
  name_locked INTEGER NOT NULL DEFAULT 0,
  representative_ad_id TEXT REFERENCES ads(id) ON DELETE SET NULL,
  confidence REAL NOT NULL DEFAULT 0,
  evidence TEXT NOT NULL DEFAULT '[]',
  conflicts TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, group_key)
);
-- Manual corrections survive automatic regrouping: pinned rows override the algorithm.
CREATE TABLE group_overrides (
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  group_key TEXT,            -- NULL means "excluded from every group"
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, ad_id)
);
CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES product_groups(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, ad_id)
);

CREATE TABLE saved_searches (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE search_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  query TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE collection_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, ad_id)
);
CREATE TABLE favorites (
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (org_id, ad_id)
);
CREATE TABLE project_ads (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'reference' CHECK (role IN ('reference','evidence')),
  added_at TEXT NOT NULL,
  PRIMARY KEY (project_id, ad_id)
);

-- Stage 2 -------------------------------------------------------------------
CREATE TABLE supplier_offers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  data TEXT NOT NULL,
  match TEXT NOT NULL DEFAULT '{}',
  is_sample INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL,
  UNIQUE (project_id, provider, external_id)
);
CREATE TABLE supplier_selection (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  primary_offer_id TEXT REFERENCES supplier_offers(id) ON DELETE SET NULL,
  backup_offer_id TEXT REFERENCES supplier_offers(id) ON DELETE SET NULL,
  variant TEXT,
  destination TEXT,
  selection_hash TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE economics (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  inputs TEXT NOT NULL,
  based_on TEXT,
  updated_at TEXT NOT NULL
);

-- Stage 3 -------------------------------------------------------------------
CREATE TABLE stores (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  current_version INTEGER,
  approved_version INTEGER,
  based_on TEXT,
  shopify_shop TEXT,
  published TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE store_versions (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  note TEXT NOT NULL,
  generator TEXT NOT NULL,
  based_on TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, version)
);

-- Assets --------------------------------------------------------------------
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  path TEXT NOT NULL,
  origin TEXT NOT NULL,
  license TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX assets_org ON assets(org_id, created_at);

-- Stage 4 -------------------------------------------------------------------
CREATE TABLE creatives (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  angle TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','rejected')),
  current_version INTEGER NOT NULL,
  approved_version INTEGER,
  based_on TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE creative_versions (
  creative_id TEXT NOT NULL REFERENCES creatives(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  note TEXT NOT NULL,
  generator TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (creative_id, version)
);
CREATE TABLE reference_analysis (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  generator TEXT NOT NULL,
  based_on TEXT,
  created_at TEXT NOT NULL
);

-- Stage 5 -------------------------------------------------------------------
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  connection_id TEXT,
  state TEXT NOT NULL,
  based_on TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE campaign_publications (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  config_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  external_ids TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE campaign_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  fetched_at TEXT NOT NULL,
  metrics TEXT NOT NULL
);

-- Integrations, AI, jobs ------------------------------------------------------
CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  credentials_enc TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  last_ok_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, provider)
);
CREATE TABLE ai_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_microusd INTEGER,
  ok INTEGER NOT NULL,
  error TEXT,
  at TEXT NOT NULL
);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  progress TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  result TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  idempotency_key TEXT UNIQUE,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  run_after TEXT NOT NULL,
  started_at TEXT,
  heartbeat_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX jobs_queue ON jobs(status, run_after);
CREATE INDEX jobs_project ON jobs(project_id, created_at);

-- Billing, usage, affiliate, audit ----------------------------------------------
CREATE TABLE subscriptions (
  org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_ref TEXT,
  subscription_ref TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  type TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (provider, event_id)
);
CREATE TABLE usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  cost_microusd INTEGER,
  at TEXT NOT NULL
);
CREATE INDEX usage_org ON usage_events(org_id, kind, at);
CREATE TABLE instance_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE affiliate_clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program TEXT NOT NULL,
  context TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  at TEXT NOT NULL
);
CREATE INDEX audit_org ON audit_events(org_id, at);
`,
  },
  {
    version: 2,
    name: 'agent_tokens',
    sql: `
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  can_spend INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX api_tokens_user ON api_tokens(user_id, org_id);
`,
  },
  {
    version: 3,
    name: 'mcp_oauth',
    sql: `
CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
ALTER TABLE api_tokens ADD COLUMN client_id TEXT;
`,
  },
  {
    version: 4,
    name: 'ai_credits',
    sql: `
CREATE TABLE credit_balances (
  org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  period TEXT,
  monthly_micro INTEGER NOT NULL DEFAULT 0,
  topup_micro INTEGER NOT NULL DEFAULT 0,
  zero_alert INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  monthly_delta INTEGER NOT NULL DEFAULT 0,
  topup_delta INTEGER NOT NULL DEFAULT 0,
  ref TEXT,
  note TEXT,
  at TEXT NOT NULL
);
CREATE UNIQUE INDEX credit_ledger_ref ON credit_ledger(kind, ref) WHERE ref IS NOT NULL;
CREATE INDEX credit_ledger_org ON credit_ledger(org_id, at);
`,
  },
];
