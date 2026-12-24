-- Kesinleşmiş alış iade faturaları sipariş satırı başına izlenir: faturası gelmeden iade edilen malın
-- faturası beklenmez, iade faturası kesilen miktar ise yeniden faturalanabilir (iş kuralı 6, 8).
CREATE TABLE purchase_order_credits (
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
CREATE UNIQUE INDEX purchase_order_credits_source_uq ON purchase_order_credits (company_id, source_id, order_line_id);
CREATE INDEX purchase_order_credits_order_ix ON purchase_order_credits (company_id, order_id);
ALTER TABLE purchase_order_lines ADD COLUMN qty_waived TEXT NOT NULL DEFAULT '0';
