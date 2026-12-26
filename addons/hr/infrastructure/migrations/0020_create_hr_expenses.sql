-- hr · Masraf talepleri (üreten: atlas make:entity)
CREATE TABLE hr_expenses (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  subject TEXT NOT NULL DEFAULT '',
  approver_user_id TEXT,
  reject_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  approval_request_id TEXT,
  approval_note TEXT NOT NULL DEFAULT '',
  tax_amount_total TEXT,
  amount_total TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_expenses_number_uq ON hr_expenses (company_id, number);
CREATE INDEX hr_expenses_status_ix ON hr_expenses (company_id, status);
CREATE INDEX hr_expenses_employee_id_ix ON hr_expenses (company_id, employee_id);
CREATE INDEX hr_expenses_approver_user_id_ix ON hr_expenses (company_id, approver_user_id);
CREATE TABLE hr_expense_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  expense_id TEXT NOT NULL REFERENCES hr_expenses (id),
  sequence INTEGER NOT NULL,
  spent_on TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES hr_expense_categories (id),
  description TEXT NOT NULL DEFAULT '',
  receipt_no TEXT NOT NULL DEFAULT '',
  tax_amount TEXT,
  amount TEXT NOT NULL
);
CREATE INDEX hr_expense_lines_expense_id_ix ON hr_expense_lines (company_id, expense_id, sequence);
CREATE INDEX hr_expense_lines_category_id_ix ON hr_expense_lines (company_id, category_id);
