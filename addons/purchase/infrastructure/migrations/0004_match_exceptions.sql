-- purchase modülü, dördüncü dilim (Modül Kitapçığı 15.4, 15.6 iş kuralı 6): üçlü eşleştirme farkları.
CREATE TABLE purchase_match_exceptions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  bill_id TEXT NOT NULL,
  bill_no TEXT NOT NULL DEFAULT '',
  bill_line_ref TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('price','qty')),
  expected TEXT NOT NULL,
  actual TEXT NOT NULL,
  qty TEXT NOT NULL DEFAULT '0',
  currency_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','rejected','void')),
  note TEXT NOT NULL DEFAULT '',
  resolved_by TEXT,
  resolved_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_match_exceptions_uq ON purchase_match_exceptions (company_id, bill_id, order_line_id, type);
CREATE INDEX purchase_match_exceptions_status_ix ON purchase_match_exceptions (company_id, status);
CREATE INDEX purchase_match_exceptions_order_ix ON purchase_match_exceptions (company_id, order_id);
