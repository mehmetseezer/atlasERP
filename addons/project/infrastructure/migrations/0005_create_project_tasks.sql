-- project · Görevler (üreten: atlas make:entity)
CREATE TABLE project_tasks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  parent_id TEXT REFERENCES project_tasks (id),
  status_id TEXT REFERENCES project_task_statuses (id),
  assignee_id TEXT,
  priority TEXT NOT NULL,
  planned_start TEXT,
  planned_end TEXT,
  estimate_hours TEXT,
  billable INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX project_tasks_number_uq ON project_tasks (company_id, number);
CREATE INDEX project_tasks_project_id_ix ON project_tasks (company_id, project_id);
CREATE INDEX project_tasks_parent_id_ix ON project_tasks (company_id, parent_id);
CREATE INDEX project_tasks_status_id_ix ON project_tasks (company_id, status_id);
CREATE INDEX project_tasks_assignee_id_ix ON project_tasks (company_id, assignee_id);
