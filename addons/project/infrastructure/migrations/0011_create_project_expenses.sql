-- project · Proje masrafları (üreten: atlas make:entity)
CREATE TABLE project_expenses (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  spent_on TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  document_no TEXT NOT NULL DEFAULT '',
  amount TEXT NOT NULL,
  billable INTEGER NOT NULL DEFAULT 0,
  markup TEXT,
  invoice_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX project_expenses_company_ix ON project_expenses (company_id);
CREATE INDEX project_expenses_status_ix ON project_expenses (company_id, status);
CREATE INDEX project_expenses_project_id_ix ON project_expenses (company_id, project_id);
