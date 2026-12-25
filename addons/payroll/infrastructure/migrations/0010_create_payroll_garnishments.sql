-- payroll · İcralar (üreten: atlas make:entity)
CREATE TABLE payroll_garnishments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  file_no TEXT NOT NULL DEFAULT '',
  office TEXT NOT NULL DEFAULT '',
  received_on TEXT NOT NULL,
  total TEXT,
  monthly_amount TEXT,
  rate TEXT,
  remaining TEXT,
  priority INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX payroll_garnishments_company_ix ON payroll_garnishments (company_id);
CREATE INDEX payroll_garnishments_employee_id_ix ON payroll_garnishments (company_id, employee_id);
