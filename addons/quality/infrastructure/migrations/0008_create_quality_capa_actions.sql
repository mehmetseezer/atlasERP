-- quality · DÖF aksiyonları (üreten: atlas make:entity)
CREATE TABLE quality_capa_actions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  capa_id TEXT NOT NULL REFERENCES quality_capas (id),
  owner_id TEXT NOT NULL,
  due_on TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  done_on TEXT,
  evidence TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX quality_capa_actions_company_ix ON quality_capa_actions (company_id);
CREATE INDEX quality_capa_actions_status_ix ON quality_capa_actions (company_id, status);
CREATE INDEX quality_capa_actions_capa_id_ix ON quality_capa_actions (company_id, capa_id);
CREATE INDEX quality_capa_actions_owner_id_ix ON quality_capa_actions (company_id, owner_id);
