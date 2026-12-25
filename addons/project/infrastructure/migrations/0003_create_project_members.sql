-- project · Ekip ve ücretler (üreten: atlas make:entity)
CREATE TABLE project_members (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  bill_rate TEXT,
  cost_rate TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX project_members_company_ix ON project_members (company_id);
CREATE INDEX project_members_project_id_ix ON project_members (company_id, project_id);
CREATE INDEX project_members_user_id_ix ON project_members (company_id, user_id);
