-- crm · Kayıp nedenleri (üreten: atlas make:entity)
CREATE TABLE crm_lost_reasons (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX crm_lost_reasons_code_uq ON crm_lost_reasons (company_id, code);
