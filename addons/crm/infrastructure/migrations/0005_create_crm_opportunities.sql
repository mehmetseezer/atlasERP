-- crm · Fırsatlar (üreten: atlas make:entity)
CREATE TABLE crm_opportunities (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  partner_id TEXT NOT NULL,
  stage_id TEXT NOT NULL REFERENCES crm_stages (id),
  expected_revenue TEXT,
  expected_close TEXT,
  probability INTEGER,
  owner_id TEXT,
  campaign_id TEXT REFERENCES crm_campaigns (id),
  quotation_id TEXT,
  lost_reason_id TEXT REFERENCES crm_lost_reasons (id),
  lost_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  amount_total TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX crm_opportunities_number_uq ON crm_opportunities (company_id, number);
CREATE INDEX crm_opportunities_status_ix ON crm_opportunities (company_id, status);
CREATE INDEX crm_opportunities_partner_id_ix ON crm_opportunities (company_id, partner_id);
CREATE INDEX crm_opportunities_stage_id_ix ON crm_opportunities (company_id, stage_id);
CREATE INDEX crm_opportunities_owner_id_ix ON crm_opportunities (company_id, owner_id);
CREATE INDEX crm_opportunities_campaign_id_ix ON crm_opportunities (company_id, campaign_id);
CREATE INDEX crm_opportunities_quotation_id_ix ON crm_opportunities (company_id, quotation_id);
CREATE INDEX crm_opportunities_lost_reason_id_ix ON crm_opportunities (company_id, lost_reason_id);
CREATE TABLE crm_opportunity_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  opportunity_id TEXT NOT NULL REFERENCES crm_opportunities (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  amount TEXT
);
CREATE INDEX crm_opportunity_lines_opportunity_id_ix ON crm_opportunity_lines (company_id, opportunity_id, sequence);
CREATE INDEX crm_opportunity_lines_variant_id_ix ON crm_opportunity_lines (company_id, variant_id);
