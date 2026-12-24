-- assets · Amortisman çalıştırmaları (üreten: atlas make:entity)
CREATE TABLE assets_depreciation_runs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  total TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_depreciation_runs_number_uq ON assets_depreciation_runs (company_id, number);
CREATE INDEX assets_depreciation_runs_status_ix ON assets_depreciation_runs (company_id, status);
