-- hr · Zimmetler (üreten: atlas make:entity)
CREATE TABLE hr_asset_issues (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  item TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  asset_ref TEXT NOT NULL DEFAULT '',
  serial_no TEXT NOT NULL DEFAULT '',
  issued_on TEXT NOT NULL,
  due_on TEXT,
  issue_condition TEXT NOT NULL DEFAULT '',
  issued_by_user_id TEXT,
  returned_on TEXT,
  return_condition TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_asset_issues_number_uq ON hr_asset_issues (company_id, number);
CREATE INDEX hr_asset_issues_status_ix ON hr_asset_issues (company_id, status);
CREATE INDEX hr_asset_issues_employee_id_ix ON hr_asset_issues (company_id, employee_id);
CREATE INDEX hr_asset_issues_issued_by_user_id_ix ON hr_asset_issues (company_id, issued_by_user_id);
