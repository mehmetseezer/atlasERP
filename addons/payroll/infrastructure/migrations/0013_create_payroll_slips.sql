-- payroll · Bordro satırları ve kalemleri (ADR-0030). Satır, hesaplandığı andaki personel, ücret ve teşvik bilgisini
-- taşır; kaynak kayıt sonradan değişse de bordro değişmez.
CREATE TABLE payroll_slips (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES payroll_periods (id),
  month TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  employee_no TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  cost_center TEXT NOT NULL DEFAULT '',
  contract_id TEXT NOT NULL REFERENCES payroll_contracts (id),
  sgk_workplace TEXT NOT NULL DEFAULT '',
  sgk_no TEXT NOT NULL DEFAULT '',
  sgk_status TEXT NOT NULL,
  -- Yalnızca bu ay giren ya da çıkan personelde dolu
  started_on TEXT,
  ended_on TEXT,
  days INTEGER NOT NULL,
  missing_days INTEGER NOT NULL DEFAULT 0,
  missing_day_code TEXT,
  gross TEXT NOT NULL,
  sgk_base TEXT NOT NULL,
  sgk_employee TEXT NOT NULL,
  unemployment_employee TEXT NOT NULL,
  insurance_relief TEXT NOT NULL,
  gv_base TEXT NOT NULL,
  gv_prior TEXT NOT NULL,
  gv TEXT NOT NULL,
  gv_exemption TEXT NOT NULL,
  dv TEXT NOT NULL,
  dv_exemption TEXT NOT NULL,
  net TEXT NOT NULL,
  deductions TEXT NOT NULL,
  payable TEXT NOT NULL,
  sgk_employer TEXT NOT NULL,
  unemployment_employer TEXT NOT NULL,
  incentive_code TEXT NOT NULL DEFAULT '',
  incentive_law TEXT NOT NULL DEFAULT '',
  incentive_document TEXT NOT NULL DEFAULT '',
  incentive_amount TEXT NOT NULL,
  employer_cost TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_slips_employee_uq ON payroll_slips (company_id, period_id, employee_id);
CREATE INDEX payroll_slips_year_ix ON payroll_slips (company_id, employee_id, month);

CREATE TABLE payroll_slip_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  slip_id TEXT NOT NULL REFERENCES payroll_slips (id),
  sequence INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('earning','deduction')),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  item_id TEXT,
  -- Kesintinin kaynağı: avans ya da icra kaydı
  source_id TEXT,
  quantity TEXT,
  amount TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_slip_lines_uq ON payroll_slip_lines (company_id, slip_id, sequence);

CREATE UNIQUE INDEX payroll_periods_month_uq ON payroll_periods (company_id, month);
CREATE UNIQUE INDEX payroll_timesheets_employee_uq ON payroll_timesheets (company_id, period_id, employee_id);
CREATE UNIQUE INDEX payroll_contracts_start_uq ON payroll_contracts (company_id, employee_id, valid_from);
CREATE UNIQUE INDEX payroll_parameters_start_uq ON payroll_parameters (company_id, name, valid_from);
CREATE UNIQUE INDEX payroll_terminations_day_uq ON payroll_terminations (company_id, employee_id, last_day);
-- Çıkış hesabı ayın bordro satırından sonra mı yapıldı? Sonra yapılan, matraha satırı da katmıştır.
ALTER TABLE payroll_terminations ADD COLUMN after_slip INTEGER NOT NULL DEFAULT 0;
