-- hr · Vardiya atamaları (üreten: atlas make:entity)
CREATE TABLE hr_shift_assignments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  shift_id TEXT NOT NULL REFERENCES hr_shifts (id),
  start_date TEXT NOT NULL,
  end_date TEXT,
  planned_by_user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX hr_shift_assignments_company_ix ON hr_shift_assignments (company_id);
CREATE INDEX hr_shift_assignments_employee_id_ix ON hr_shift_assignments (company_id, employee_id);
CREATE INDEX hr_shift_assignments_shift_id_ix ON hr_shift_assignments (company_id, shift_id);
CREATE INDEX hr_shift_assignments_planned_by_user_id_ix ON hr_shift_assignments (company_id, planned_by_user_id);
