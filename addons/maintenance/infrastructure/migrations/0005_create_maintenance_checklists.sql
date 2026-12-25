-- maintenance · Kontrol listeleri (üreten: atlas make:entity)
CREATE TABLE maintenance_checklists (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_checklists_code_uq ON maintenance_checklists (company_id, code);
CREATE TABLE maintenance_checklist_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  checklist_id TEXT NOT NULL REFERENCES maintenance_checklists (id),
  sequence INTEGER NOT NULL,
  question TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  mandatory INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  min_value TEXT,
  max_value TEXT
);
CREATE INDEX maintenance_checklist_lines_checklist_id_ix ON maintenance_checklist_lines (company_id, checklist_id, sequence);
