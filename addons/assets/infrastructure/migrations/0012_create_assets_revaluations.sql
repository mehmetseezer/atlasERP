-- assets · Yeniden değerlemeler (üreten: atlas make:entity)
CREATE TABLE assets_revaluations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  rate TEXT NOT NULL,
  class_id TEXT REFERENCES assets_classes (id),
  cost_increase TEXT,
  accumulated_increase TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_revaluations_number_uq ON assets_revaluations (company_id, number);
CREATE INDEX assets_revaluations_status_ix ON assets_revaluations (company_id, status);
CREATE INDEX assets_revaluations_class_id_ix ON assets_revaluations (company_id, class_id);
