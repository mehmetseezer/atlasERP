-- hr · Departmanlar (üreten: atlas make:entity)
CREATE TABLE hr_departments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES hr_departments (id),
  cost_center TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_departments_code_uq ON hr_departments (company_id, code);
CREATE INDEX hr_departments_parent_id_ix ON hr_departments (company_id, parent_id);
