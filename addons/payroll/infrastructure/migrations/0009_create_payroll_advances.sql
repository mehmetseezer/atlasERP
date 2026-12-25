-- payroll · Avanslar (üreten: atlas make:entity)
CREATE TABLE payroll_advances (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  paid_on TEXT NOT NULL,
  amount TEXT NOT NULL,
  installments INTEGER NOT NULL,
  remaining TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_advances_number_uq ON payroll_advances (company_id, number);
CREATE INDEX payroll_advances_employee_id_ix ON payroll_advances (company_id, employee_id);
