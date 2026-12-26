-- payroll · Fark bordrosu (ADR-0052): geriye dönük ücret artışının geçmiş aylara düşen farkı. Tutarlar TL, ölçek 2.
CREATE TABLE payroll_retro_runs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  from_month TEXT NOT NULL,
  to_month TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
  -- Farkın ödeneceği bordro dönemi; onayda bağlanır
  period_id TEXT REFERENCES payroll_periods (id),
  -- Hesaba alınmayan personel ve nedeni
  skipped TEXT NOT NULL DEFAULT '',
  gross_total TEXT NOT NULL DEFAULT '0.00',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_retro_runs_number_uq ON payroll_retro_runs (company_id, number);
CREATE INDEX payroll_retro_runs_period_ix ON payroll_retro_runs (company_id, period_id);

CREATE TABLE payroll_retro_people (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES payroll_retro_runs (id),
  employee_id TEXT NOT NULL,
  employee_no TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  -- Aylık brüt: ilk aydaki ve olması gereken
  old_wage TEXT NOT NULL,
  new_wage TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_retro_people_employee_uq ON payroll_retro_people (company_id, run_id, employee_id);

CREATE TABLE payroll_retro_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES payroll_retro_runs (id),
  employee_id TEXT NOT NULL,
  month TEXT NOT NULL,
  -- Ayda ücrete göre ödenmiş tutar ve önceki fark bordrolarında verilen
  paid TEXT NOT NULL,
  settled TEXT NOT NULL,
  gross TEXT NOT NULL,
  sgk_base TEXT NOT NULL,
  sgk_employee TEXT NOT NULL,
  unemployment_employee TEXT NOT NULL,
  sgk_employer TEXT NOT NULL,
  unemployment_employer TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_retro_lines_month_uq ON payroll_retro_lines (company_id, run_id, employee_id, month);
CREATE INDEX payroll_retro_lines_employee_ix ON payroll_retro_lines (company_id, employee_id, month);
