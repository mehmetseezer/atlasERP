-- Satış üçüncü dilim (Modül Kitapçığı sales, iş kuralları 10 ve 12): iade ve proforma.
CREATE TABLE sales_return_reasons (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_return_reasons_code ON sales_return_reasons (company_id, code);

CREATE TABLE sales_returns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  sales_rep_user_id TEXT,
  reason_id TEXT,
  return_date TEXT NOT NULL,
  refund_method TEXT NOT NULL DEFAULT 'credit_note' CHECK (refund_method IN ('credit_note','replacement')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_returns_number ON sales_returns (company_id, number);
CREATE INDEX sales_returns_order ON sales_returns (company_id, order_id);

CREATE TABLE sales_return_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  return_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  uom_code TEXT,
  condition TEXT NOT NULL DEFAULT 'resellable' CHECK (condition IN ('resellable','damaged')),
  sequence INTEGER NOT NULL
);
CREATE INDEX sales_return_lines_return ON sales_return_lines (company_id, return_id);

-- Proforma numarası belgeye bir kez verilir; mali kayıt oluşturmaz (iş kuralı 12).
ALTER TABLE sales_orders ADD COLUMN proforma_no TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_quotations ADD COLUMN proforma_no TEXT NOT NULL DEFAULT '';
