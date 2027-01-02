-- payroll · Ayın işi (ADR-0085): her ay süren ödeme ve kesintiler, pusula dağıtımı, hatırlatma sorumlusu, BES şirketi
CREATE TABLE payroll_recurring_items (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES payroll_items (id),
  amount TEXT NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('fixed','days','worked')),
  from_month TEXT NOT NULL,
  to_month TEXT,
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX payroll_recurring_items_employee_ix ON payroll_recurring_items (company_id, employee_id);

ALTER TABLE payroll_periods ADD COLUMN slips_sent_at TEXT;
ALTER TABLE payroll_slips ADD COLUMN emailed_to TEXT NOT NULL DEFAULT '';
ALTER TABLE payroll_slips ADD COLUMN viewed_at TEXT;
ALTER TABLE payroll_settings ADD COLUMN responsible_user_id TEXT;
ALTER TABLE payroll_settings ADD COLUMN pension_provider TEXT NOT NULL DEFAULT '';
