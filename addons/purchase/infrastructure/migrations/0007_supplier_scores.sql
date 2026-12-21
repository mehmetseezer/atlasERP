-- Tedarikçi değerlendirme okuma modeli (Modül Kitapçığı 15.4 purchase_supplier_scores).
-- Dönem YYYY-AA. Oranlar yüzde, bir ondalık; ölçülemeyen oran boş metin.
CREATE TABLE purchase_supplier_scores (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  period TEXT NOT NULL,
  receipts_measured INTEGER NOT NULL DEFAULT 0,
  receipts_on_time INTEGER NOT NULL DEFAULT 0,
  on_time_rate TEXT NOT NULL DEFAULT '',
  qty_received TEXT NOT NULL DEFAULT '0',
  qty_returned TEXT NOT NULL DEFAULT '0',
  return_rate TEXT NOT NULL DEFAULT '',
  qty_inspected TEXT NOT NULL DEFAULT '0',
  qty_rejected TEXT NOT NULL DEFAULT '0',
  quality_reject_rate TEXT NOT NULL DEFAULT '',
  bills_measured INTEGER NOT NULL DEFAULT 0,
  price_variance TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_supplier_scores_uq ON purchase_supplier_scores (company_id, supplier_id, period);
