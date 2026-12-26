-- crm · Web formları (üreten: atlas make:entity)
CREATE TABLE crm_web_forms (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  source_id TEXT REFERENCES crm_sources (id),
  campaign_id TEXT REFERENCES crm_campaigns (id),
  owner_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  intro TEXT NOT NULL DEFAULT '',
  phone_field TEXT NOT NULL,
  ask_industry INTEGER NOT NULL DEFAULT 0,
  ask_company_size INTEGER NOT NULL DEFAULT 0,
  thanks TEXT NOT NULL DEFAULT '',
  privacy_text TEXT NOT NULL DEFAULT '',
  ask_consent INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX crm_web_forms_company_ix ON crm_web_forms (company_id);
CREATE INDEX crm_web_forms_source_id_ix ON crm_web_forms (company_id, source_id);
CREATE INDEX crm_web_forms_campaign_id_ix ON crm_web_forms (company_id, campaign_id);
CREATE INDEX crm_web_forms_owner_id_ix ON crm_web_forms (company_id, owner_id);
