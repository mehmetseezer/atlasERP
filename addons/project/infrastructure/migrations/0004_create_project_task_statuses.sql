-- project · Görev durumları (üreten: atlas make:entity)
CREATE TABLE project_task_statuses (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  sequence INTEGER NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  project_id TEXT REFERENCES project_projects (id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX project_task_statuses_code_uq ON project_task_statuses (company_id, code);
CREATE INDEX project_task_statuses_project_id_ix ON project_task_statuses (company_id, project_id);
