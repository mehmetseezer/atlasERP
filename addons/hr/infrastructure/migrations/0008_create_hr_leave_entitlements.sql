-- hr · İzin hak edişleri (üreten: atlas make:entity)
CREATE TABLE hr_leave_entitlements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  type_id TEXT NOT NULL REFERENCES hr_leave_types (id),
  granted_on TEXT NOT NULL,
  days TEXT NOT NULL,
  source TEXT,
  seniority_year INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX hr_leave_entitlements_company_ix ON hr_leave_entitlements (company_id);
CREATE INDEX hr_leave_entitlements_employee_id_ix ON hr_leave_entitlements (company_id, employee_id);
CREATE INDEX hr_leave_entitlements_type_id_ix ON hr_leave_entitlements (company_id, type_id);
