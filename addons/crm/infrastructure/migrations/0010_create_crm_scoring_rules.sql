-- crm · Puanlama kuralları (üreten: atlas make:entity)
CREATE TABLE crm_scoring_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  criterion TEXT NOT NULL,
  source_id TEXT REFERENCES crm_sources (id),
  industry TEXT,
  company_size TEXT,
  min_activities INTEGER,
  points INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX crm_scoring_rules_company_ix ON crm_scoring_rules (company_id);
CREATE INDEX crm_scoring_rules_source_id_ix ON crm_scoring_rules (company_id, source_id);
