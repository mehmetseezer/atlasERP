-- finance modülü, dördüncü dilim (Modül Kitapçığı finance, iş kuralı 4, 13 ve "Raporlar"):
-- faturalanmamış sevk uyarısının süresi (0: kapalı) ve kasa gün sonu sayımları.
ALTER TABLE finance_settings ADD COLUMN invoice_due_days INTEGER NOT NULL DEFAULT 7;

CREATE TABLE finance_cash_closings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  cashbox_id TEXT NOT NULL,
  date TEXT NOT NULL,
  expected TEXT NOT NULL,
  counted TEXT NOT NULL,
  difference TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  closed_by TEXT,
  closed_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX finance_cash_closings_uq ON finance_cash_closings (company_id, cashbox_id, date);
