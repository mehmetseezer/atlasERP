-- Satış ikinci dilim (Modül Kitapçığı sales, iş kuralları 3, 5, 7, 8, 9): onay akışı, kredi
-- blokesi, sevk ve fatura hareketleri.
ALTER TABLE sales_orders ADD COLUMN approval_request_id TEXT;
ALTER TABLE sales_orders ADD COLUMN approval_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_orders ADD COLUMN credit_total TEXT NOT NULL DEFAULT '';

-- stock kurulu değilken onaylanan sipariş "sevk edildi" sayılsın mı (kitapçık: "ayar ile").
ALTER TABLE sales_settings ADD COLUMN deliver_without_stock INTEGER NOT NULL DEFAULT 0;

-- Sevk ve fatura hareketleri: kaynak belge × sipariş satırı başına tek kayıt. Aynı belge yeniden
-- gelirse miktar üzerine yazılır, toplanmaz (kabul 4: olay iki kez gelirse miktar değişmez).
CREATE TABLE sales_order_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('delivery','invoice')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  is_cancelled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_order_moves_source ON sales_order_moves (company_id, kind, source_id, order_line_id);
CREATE INDEX sales_order_moves_order ON sales_order_moves (company_id, order_id);
