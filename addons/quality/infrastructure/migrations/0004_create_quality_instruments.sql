-- quality · Ölçüm aletleri (üreten: atlas make:entity)
CREATE TABLE quality_instruments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  serial_no TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  interval_days INTEGER NOT NULL,
  calibrated_on TEXT,
  certificate_no TEXT NOT NULL DEFAULT '',
  next_due_on TEXT,
  responsible_id TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_instruments_code_uq ON quality_instruments (company_id, code);
CREATE INDEX quality_instruments_responsible_id_ix ON quality_instruments (company_id, responsible_id);
