-- project · Görev bağımlılıkları (üreten: atlas make:entity)
CREATE TABLE project_task_links (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  from_task_id TEXT NOT NULL REFERENCES project_tasks (id),
  to_task_id TEXT NOT NULL REFERENCES project_tasks (id),
  lag_days INTEGER NOT NULL,
  project_id TEXT REFERENCES project_projects (id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX project_task_links_company_ix ON project_task_links (company_id);
CREATE INDEX project_task_links_from_task_id_ix ON project_task_links (company_id, from_task_id);
CREATE INDEX project_task_links_to_task_id_ix ON project_task_links (company_id, to_task_id);
CREATE INDEX project_task_links_project_id_ix ON project_task_links (company_id, project_id);
CREATE UNIQUE INDEX project_task_links_from_task_id_to_task_id_uq ON project_task_links (company_id, from_task_id, to_task_id);
