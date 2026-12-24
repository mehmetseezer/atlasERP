-- crm · Aktiviteler (üreten: atlas make:entity)
CREATE TABLE crm_activities (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL,
  owner_id TEXT,
  opportunity_id TEXT REFERENCES crm_opportunities (id),
  lead_id TEXT REFERENCES crm_leads (id),
  duration_min INTEGER,
  outcome TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX crm_activities_company_ix ON crm_activities (company_id);
CREATE INDEX crm_activities_status_ix ON crm_activities (company_id, status);
CREATE INDEX crm_activities_owner_id_ix ON crm_activities (company_id, owner_id);
CREATE INDEX crm_activities_opportunity_id_ix ON crm_activities (company_id, opportunity_id);
CREATE INDEX crm_activities_lead_id_ix ON crm_activities (company_id, lead_id);
