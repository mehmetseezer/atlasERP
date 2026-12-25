-- pos · Hediye çekleri (üreten: atlas make:entity)
CREATE TABLE pos_gift_cards (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  amount TEXT,
  balance TEXT,
  issued_on TEXT,
  valid_to TEXT,
  receipt_id TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pos_gift_cards_code_uq ON pos_gift_cards (company_id, code);
