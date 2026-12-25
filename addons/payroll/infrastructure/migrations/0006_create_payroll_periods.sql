-- payroll · Bordro dönemleri (üreten: atlas make:entity)
CREATE TABLE payroll_periods (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  month TEXT NOT NULL DEFAULT '',
  payment_date TEXT,
  employee_count INTEGER,
  gross_total TEXT,
  net_total TEXT,
  cost_total TEXT,
  posted_on TEXT,
  reverse_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  approval_request_id TEXT,
  approval_note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_periods_number_uq ON payroll_periods (company_id, number);
CREATE INDEX payroll_periods_status_ix ON payroll_periods (company_id, status);
