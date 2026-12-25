-- payroll · Değişken girişler (üreten: atlas make:entity)
CREATE TABLE payroll_adjustments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES payroll_periods (id),
  employee_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES payroll_items (id),
  amount TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX payroll_adjustments_company_ix ON payroll_adjustments (company_id);
CREATE INDEX payroll_adjustments_period_id_ix ON payroll_adjustments (company_id, period_id);
CREATE INDEX payroll_adjustments_employee_id_ix ON payroll_adjustments (company_id, employee_id);
CREATE INDEX payroll_adjustments_item_id_ix ON payroll_adjustments (company_id, item_id);
