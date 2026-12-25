-- payroll · SGK teşvikleri (üreten: atlas make:entity)
CREATE TABLE payroll_incentives (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  law_no TEXT NOT NULL DEFAULT '',
  document_type TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,
  rate TEXT NOT NULL,
  base TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_incentives_code_uq ON payroll_incentives (company_id, code);
