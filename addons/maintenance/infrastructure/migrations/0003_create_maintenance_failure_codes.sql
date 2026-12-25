-- maintenance · Arıza kodları (üreten: atlas make:entity)
CREATE TABLE maintenance_failure_codes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_failure_codes_code_uq ON maintenance_failure_codes (company_id, code);
