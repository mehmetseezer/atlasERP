-- purchase · Fason hizmet siparişinin üretimdeki kaynağı (elle yazıldı, ADR-0020)
CREATE TABLE purchase_subcontracts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Fason operasyon; modüller arası olduğu için yabancı anahtar yoktur
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  -- Üretimin teslim aldığı toplam miktar; sipariş onaylı değilken de birikir
  qty_received TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_subcontracts_source_uq ON purchase_subcontracts (company_id, source_id);
CREATE INDEX purchase_subcontracts_order ON purchase_subcontracts (company_id, order_id);
