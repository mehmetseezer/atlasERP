-- project · Zaman kayıtları (üreten: atlas make:entity)
CREATE TABLE project_timesheets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  task_id TEXT REFERENCES project_tasks (id),
  user_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  hours TEXT NOT NULL,
  billable INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  bill_rate TEXT,
  invoice_id TEXT NOT NULL DEFAULT '',
  reject_reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX project_timesheets_company_ix ON project_timesheets (company_id);
CREATE INDEX project_timesheets_status_ix ON project_timesheets (company_id, status);
CREATE INDEX project_timesheets_project_id_ix ON project_timesheets (company_id, project_id);
CREATE INDEX project_timesheets_task_id_ix ON project_timesheets (company_id, task_id);
CREATE INDEX project_timesheets_user_id_ix ON project_timesheets (company_id, user_id);
