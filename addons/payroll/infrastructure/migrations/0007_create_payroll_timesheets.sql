-- payroll · Puantajlar (üreten: atlas make:entity)
CREATE TABLE payroll_timesheets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES payroll_periods (id),
  employee_id TEXT NOT NULL,
  source TEXT,
  sgk_days INTEGER,
  employed_days INTEGER NOT NULL,
  worked_days INTEGER,
  weekend_days INTEGER,
  holiday_days INTEGER,
  paid_leave_days INTEGER,
  unpaid_leave_days INTEGER,
  sick_days INTEGER,
  missing_day_code TEXT,
  overtime_hours TEXT,
  excess_hours TEXT,
  holiday_work_days TEXT,
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX payroll_timesheets_company_ix ON payroll_timesheets (company_id);
CREATE INDEX payroll_timesheets_period_id_ix ON payroll_timesheets (company_id, period_id);
CREATE INDEX payroll_timesheets_employee_id_ix ON payroll_timesheets (company_id, employee_id);
