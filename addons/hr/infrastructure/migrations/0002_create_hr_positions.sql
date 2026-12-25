-- hr · Pozisyonlar (üreten: atlas make:entity)
CREATE TABLE hr_positions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  department_id TEXT REFERENCES hr_departments (id),
  headcount INTEGER,
  grade TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_positions_code_uq ON hr_positions (company_id, code);
CREATE INDEX hr_positions_department_id_ix ON hr_positions (company_id, department_id);
