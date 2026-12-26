-- project · Kilometre taşları (üreten: atlas make:entity)
CREATE TABLE project_milestones (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  name TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  amount TEXT,
  task_id TEXT REFERENCES project_tasks (id),
  reached_on TEXT,
  invoice_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX project_milestones_company_ix ON project_milestones (company_id);
CREATE INDEX project_milestones_status_ix ON project_milestones (company_id, status);
CREATE INDEX project_milestones_project_id_ix ON project_milestones (company_id, project_id);
CREATE INDEX project_milestones_task_id_ix ON project_milestones (company_id, task_id);
