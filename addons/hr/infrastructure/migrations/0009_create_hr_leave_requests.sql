-- hr · İzin talepleri (üreten: atlas make:entity)
CREATE TABLE hr_leave_requests (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  type_id TEXT NOT NULL REFERENCES hr_leave_types (id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  half_day INTEGER NOT NULL DEFAULT 0,
  days TEXT,
  document_no TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  approver_user_id TEXT,
  reject_reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  approval_request_id TEXT,
  approval_note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_leave_requests_number_uq ON hr_leave_requests (company_id, number);
CREATE INDEX hr_leave_requests_status_ix ON hr_leave_requests (company_id, status);
CREATE INDEX hr_leave_requests_employee_id_ix ON hr_leave_requests (company_id, employee_id);
CREATE INDEX hr_leave_requests_type_id_ix ON hr_leave_requests (company_id, type_id);
CREATE INDEX hr_leave_requests_approver_user_id_ix ON hr_leave_requests (company_id, approver_user_id);
