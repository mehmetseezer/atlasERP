-- hr · İstihdam dönemleri (üreten: atlas make:entity)
CREATE TABLE hr_employments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  start_date TEXT NOT NULL,
  department_id TEXT NOT NULL REFERENCES hr_departments (id),
  position_id TEXT NOT NULL REFERENCES hr_positions (id),
  manager_id TEXT REFERENCES hr_employees (id),
  contract_type TEXT NOT NULL,
  work_type TEXT NOT NULL,
  probation_end TEXT,
  sgk_workplace TEXT NOT NULL DEFAULT '',
  sgk_no TEXT NOT NULL DEFAULT '',
  end_date TEXT,
  termination_code_id TEXT REFERENCES hr_termination_codes (id),
  termination_reason TEXT NOT NULL DEFAULT '',
  remaining_leave TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_employments_number_uq ON hr_employments (company_id, number);
CREATE INDEX hr_employments_status_ix ON hr_employments (company_id, status);
CREATE INDEX hr_employments_employee_id_ix ON hr_employments (company_id, employee_id);
CREATE INDEX hr_employments_department_id_ix ON hr_employments (company_id, department_id);
CREATE INDEX hr_employments_position_id_ix ON hr_employments (company_id, position_id);
CREATE INDEX hr_employments_manager_id_ix ON hr_employments (company_id, manager_id);
CREATE INDEX hr_employments_termination_code_id_ix ON hr_employments (company_id, termination_code_id);
