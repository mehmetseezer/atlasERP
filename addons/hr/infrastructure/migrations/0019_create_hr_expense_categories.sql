-- hr · Masraf türleri (üreten: atlas make:entity)
CREATE TABLE hr_expense_categories (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  receipt_required INTEGER NOT NULL DEFAULT 0,
  daily_limit TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_expense_categories_code_uq ON hr_expense_categories (company_id, code);
