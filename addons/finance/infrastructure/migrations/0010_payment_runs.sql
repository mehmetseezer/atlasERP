-- finance · Ödeme önerisi (Modül Kitapçığı finance, "Tahsilat ve ödeme"): vadesi gelen satıcı faturaları topluca ödenir
CREATE TABLE finance_payment_runs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  bank_account_id TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  -- Bu güne kadar (dahil) vadesi gelen faturalar önerilir
  due_until TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','posted')),
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_payment_runs_date_ix ON finance_payment_runs (company_id, date);

CREATE TABLE finance_payment_run_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  installment_id TEXT,
  invoice_no TEXT NOT NULL,
  due_date TEXT NOT NULL,
  amount TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 1,
  -- Kesinleşince carinin ödemesi
  payment_id TEXT
);
CREATE INDEX finance_payment_run_lines_run_ix ON finance_payment_run_lines (company_id, run_id);
CREATE INDEX finance_payment_run_lines_invoice_ix ON finance_payment_run_lines (company_id, invoice_id);
