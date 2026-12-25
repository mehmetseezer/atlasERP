-- payroll · Kıdem ve ihbar hesabı (üreten: atlas make:entity)
CREATE TABLE payroll_terminations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  hired_on TEXT NOT NULL,
  last_day TEXT NOT NULL,
  monthly_wage TEXT,
  benefits TEXT,
  severance_due INTEGER NOT NULL DEFAULT 0,
  notice_due INTEGER NOT NULL DEFAULT 0,
  unused_leave_days TEXT,
  seniority_days INTEGER,
  notice_weeks INTEGER,
  severance TEXT,
  notice_pay TEXT,
  leave_pay TEXT,
  sgk_total TEXT,
  tax_base TEXT,
  income_tax TEXT,
  stamp_tax TEXT,
  net TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_terminations_number_uq ON payroll_terminations (company_id, number);
CREATE INDEX payroll_terminations_status_ix ON payroll_terminations (company_id, status);
CREATE INDEX payroll_terminations_employee_id_ix ON payroll_terminations (company_id, employee_id);
