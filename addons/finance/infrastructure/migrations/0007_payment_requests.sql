-- finance · Ödeme talepleri (ADR-0030): başka modülün açtığı, cari hesabı olmayan alacaklıya (personel) ödeme.
CREATE TABLE finance_payment_requests (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL,
  payee_name TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  amount TEXT NOT NULL,
  due_date TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('open','paid','cancelled')),
  -- Ödemeyi yapan kasa ya da banka fişi
  cash_entry_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_payment_requests_source_uq ON finance_payment_requests (company_id, source_type, source_id);
CREATE INDEX finance_payment_requests_due_ix ON finance_payment_requests (company_id, status, due_date);
CREATE INDEX finance_payment_requests_entry_ix ON finance_payment_requests (company_id, cash_entry_id);
