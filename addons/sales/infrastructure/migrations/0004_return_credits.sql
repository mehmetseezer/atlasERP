-- Kesinleşmiş iade faturaları sipariş satırı başına izlenir: faturalanmadan iade edilen mal
-- faturalanmaz, iade faturası kesilen miktar ise yeniden faturalanabilir (iş kuralı 8, 10).
CREATE TABLE sales_order_credits (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  is_cancelled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_order_credits_source ON sales_order_credits (company_id, source_id, order_line_id);
CREATE INDEX sales_order_credits_order ON sales_order_credits (company_id, order_id);
ALTER TABLE sales_order_lines ADD COLUMN qty_waived TEXT NOT NULL DEFAULT '0';
