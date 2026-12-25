-- payroll · Ücret tanımları (üreten: atlas make:entity)
CREATE TABLE payroll_contracts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  is_minimum_wage INTEGER NOT NULL DEFAULT 0,
  wage_type TEXT NOT NULL,
  wage_period TEXT NOT NULL,
  amount TEXT,
  sgk_status TEXT NOT NULL,
  incentive_id TEXT REFERENCES payroll_incentives (id),
  disability_degree TEXT,
  bes_rate TEXT,
  opening_tax_base TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_contracts_number_uq ON payroll_contracts (company_id, number);
CREATE INDEX payroll_contracts_employee_id_ix ON payroll_contracts (company_id, employee_id);
CREATE INDEX payroll_contracts_incentive_id_ix ON payroll_contracts (company_id, incentive_id);
