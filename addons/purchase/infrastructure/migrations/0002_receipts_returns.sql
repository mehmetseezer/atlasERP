-- purchase modülü, ikinci dilim (Modül Kitapçığı 15.4, 15.6 iş kuralları 4, 5, 8): kabul ve fatura
-- hareketleri (kaynak belge × sipariş satırı) ve satın alma iadesi.
CREATE TABLE purchase_order_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('receipt','bill')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  unit_price TEXT NOT NULL DEFAULT '',
  is_cancelled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX purchase_order_moves_order_ix ON purchase_order_moves (company_id, order_id);
CREATE UNIQUE INDEX purchase_order_moves_source_uq ON purchase_order_moves (company_id, kind, source_id, order_line_id);

CREATE TABLE purchase_returns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  order_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  buyer_user_id TEXT,
  return_date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','cancelled')),
  transfer_no TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_returns_number_uq ON purchase_returns (company_id, number);
CREATE INDEX purchase_returns_order_ix ON purchase_returns (company_id, order_id);
CREATE INDEX purchase_returns_supplier_ix ON purchase_returns (company_id, supplier_id);

CREATE TABLE purchase_return_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  return_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  sequence INTEGER NOT NULL
);
CREATE INDEX purchase_return_lines_return_ix ON purchase_return_lines (company_id, return_id);
