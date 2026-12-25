-- quality · Muayenenin özellikleri ve ölçüm sonuçları (ADR-0028)
CREATE TABLE quality_inspection_characteristics (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  inspection_id TEXT NOT NULL REFERENCES quality_inspections (id),
  sequence INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  nominal TEXT,
  lower_limit TEXT,
  upper_limit TEXT,
  choices TEXT NOT NULL DEFAULT '',
  accepted TEXT NOT NULL DEFAULT '',
  critical INTEGER NOT NULL DEFAULT 0,
  instrument_id TEXT REFERENCES quality_instruments (id)
);
CREATE INDEX quality_inspection_characteristics_inspection_ix ON quality_inspection_characteristics (company_id, inspection_id);
CREATE TABLE quality_inspection_results (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  inspection_id TEXT NOT NULL REFERENCES quality_inspections (id),
  characteristic_id TEXT NOT NULL REFERENCES quality_inspection_characteristics (id),
  sample_no INTEGER NOT NULL,
  value TEXT NOT NULL,
  passed INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX quality_inspection_results_uq ON quality_inspection_results (company_id, characteristic_id, sample_no);
CREATE INDEX quality_inspection_results_inspection_ix ON quality_inspection_results (company_id, inspection_id);
CREATE INDEX quality_inspections_source_ix ON quality_inspections (company_id, source_type, source_id);
