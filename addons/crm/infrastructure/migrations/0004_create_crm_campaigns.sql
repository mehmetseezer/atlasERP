-- crm · Kampanyalar (üreten: atlas make:entity)
CREATE TABLE crm_campaigns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL,
  starts_on TEXT,
  ends_on TEXT,
  budget TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX crm_campaigns_company_ix ON crm_campaigns (company_id);
CREATE INDEX crm_campaigns_status_ix ON crm_campaigns (company_id, status);
