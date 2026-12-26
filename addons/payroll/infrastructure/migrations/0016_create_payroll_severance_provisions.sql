-- payroll · Kıdem tazminatı karşılığı (ADR-0052). Tutarlar TL, ölçek 2.
CREATE TABLE payroll_severance_provisions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  month TEXT NOT NULL,
  -- Kıdeme hak kazanmadan ayrılması beklenen payın yüzdesi
  leaver_rate TEXT NOT NULL DEFAULT '0',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  -- Bu karşılıktan önceki son kesinleşmiş karşılık
  previous_id TEXT REFERENCES payroll_severance_provisions (id),
  total TEXT NOT NULL DEFAULT '0.00',
  previous_total TEXT NOT NULL DEFAULT '0.00',
  reverse_reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_severance_provisions_number_uq ON payroll_severance_provisions (company_id, number);
CREATE UNIQUE INDEX payroll_severance_provisions_month_uq ON payroll_severance_provisions (company_id, month);

CREATE TABLE payroll_severance_provision_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  provision_id TEXT NOT NULL REFERENCES payroll_severance_provisions (id),
  employee_id TEXT NOT NULL,
  employee_no TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  cost_center TEXT NOT NULL DEFAULT '',
  hired_on TEXT NOT NULL,
  years INTEGER NOT NULL,
  days INTEGER NOT NULL,
  wage TEXT NOT NULL,
  -- Ay sonunda ayrılsa ödenecek kıdem ve ayrılan karşılık
  liability TEXT NOT NULL,
  provision TEXT NOT NULL
);
CREATE UNIQUE INDEX payroll_severance_provision_lines_employee_uq ON payroll_severance_provision_lines (company_id, provision_id, employee_id);
