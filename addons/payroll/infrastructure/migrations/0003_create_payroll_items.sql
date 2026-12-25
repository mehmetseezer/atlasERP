-- payroll · Ödeme ve kesinti türleri (üreten: atlas make:entity)
CREATE TABLE payroll_items (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  sgk_subject INTEGER NOT NULL DEFAULT 0,
  gv_subject INTEGER NOT NULL DEFAULT 0,
  dv_subject INTEGER NOT NULL DEFAULT 0,
  is_meal INTEGER NOT NULL DEFAULT 0,
  tax_relief TEXT,
  account_role TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_items_code_uq ON payroll_items (company_id, code);
