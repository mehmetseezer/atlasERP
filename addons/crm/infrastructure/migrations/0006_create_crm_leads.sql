-- crm · Adaylar (üreten: atlas make:entity)
CREATE TABLE crm_leads (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  tax_number TEXT NOT NULL DEFAULT '',
  tax_office_id TEXT,
  source_id TEXT REFERENCES crm_sources (id),
  campaign_id TEXT REFERENCES crm_campaigns (id),
  owner_id TEXT,
  score INTEGER,
  consent_marketing INTEGER NOT NULL DEFAULT 0,
  disqualify_reason TEXT NOT NULL DEFAULT '',
  partner_id TEXT,
  opportunity_id TEXT REFERENCES crm_opportunities (id),
  stage_id TEXT REFERENCES crm_stages (id),
  status TEXT NOT NULL DEFAULT 'new',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX crm_leads_number_uq ON crm_leads (company_id, number);
CREATE INDEX crm_leads_status_ix ON crm_leads (company_id, status);
CREATE INDEX crm_leads_tax_office_id_ix ON crm_leads (company_id, tax_office_id);
CREATE INDEX crm_leads_source_id_ix ON crm_leads (company_id, source_id);
CREATE INDEX crm_leads_campaign_id_ix ON crm_leads (company_id, campaign_id);
CREATE INDEX crm_leads_owner_id_ix ON crm_leads (company_id, owner_id);
CREATE INDEX crm_leads_partner_id_ix ON crm_leads (company_id, partner_id);
CREATE INDEX crm_leads_opportunity_id_ix ON crm_leads (company_id, opportunity_id);
CREATE INDEX crm_leads_stage_id_ix ON crm_leads (company_id, stage_id);
