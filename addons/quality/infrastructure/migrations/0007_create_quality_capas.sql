-- quality · DÖF kayıtları (üreten: atlas make:entity)
CREATE TABLE quality_capas (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  due_on TEXT,
  problem TEXT NOT NULL DEFAULT '',
  analysis_method TEXT NOT NULL,
  why1 TEXT NOT NULL DEFAULT '',
  why2 TEXT NOT NULL DEFAULT '',
  why3 TEXT NOT NULL DEFAULT '',
  why4 TEXT NOT NULL DEFAULT '',
  why5 TEXT NOT NULL DEFAULT '',
  cause_people TEXT NOT NULL DEFAULT '',
  cause_method TEXT NOT NULL DEFAULT '',
  cause_machine TEXT NOT NULL DEFAULT '',
  cause_material TEXT NOT NULL DEFAULT '',
  cause_measurement TEXT NOT NULL DEFAULT '',
  cause_environment TEXT NOT NULL DEFAULT '',
  root_cause TEXT NOT NULL DEFAULT '',
  check_on TEXT,
  effective TEXT,
  check_note TEXT NOT NULL DEFAULT '',
  closed_on TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_capas_number_uq ON quality_capas (company_id, number);
CREATE INDEX quality_capas_status_ix ON quality_capas (company_id, status);
CREATE INDEX quality_capas_owner_id_ix ON quality_capas (company_id, owner_id);
