-- hr · Resmî tatiller (üreten: atlas make:entity)
CREATE TABLE hr_holidays (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  half_day INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_holidays_code_uq ON hr_holidays (company_id, code);
