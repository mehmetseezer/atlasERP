-- project · Hakedişler (üreten: atlas make:entity)
CREATE TABLE project_progress_bills (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES project_projects (id),
  period_end TEXT NOT NULL,
  progress_percent TEXT NOT NULL,
  contract_amount TEXT,
  cumulative_amount TEXT,
  previous_amount TEXT,
  this_amount TEXT,
  invoice_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  approval_request_id TEXT,
  approval_note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX project_progress_bills_number_uq ON project_progress_bills (company_id, number);
CREATE INDEX project_progress_bills_status_ix ON project_progress_bills (company_id, status);
CREATE INDEX project_progress_bills_project_id_ix ON project_progress_bills (company_id, project_id);
