-- crm · Aşamalar (üreten: atlas make:entity)
CREATE TABLE crm_stages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  sequence INTEGER NOT NULL,
  probability INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX crm_stages_code_uq ON crm_stages (company_id, code);
