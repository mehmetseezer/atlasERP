-- stock · üçüncü dilim: rezervasyon (Modül Kitapçığı stock, iş kuralları 4 ve 6). Miktar stok
-- biriminde; quants.reserved_qty bu tablonun etkin kayıtlarının toplamıdır.
CREATE TABLE stock_reservations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  lot_id TEXT,
  qty TEXT NOT NULL,
  -- Kaynak: transfer satırı (stock.transfer) ya da üst modül belgesi (sales.order ...)
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_line_id TEXT NOT NULL DEFAULT '',
  transfer_line_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released', 'consumed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX stock_reservations_line ON stock_reservations (company_id, transfer_line_id, status);
CREATE INDEX stock_reservations_source ON stock_reservations (company_id, source_type, source_id, status);
CREATE INDEX stock_reservations_quant ON stock_reservations (company_id, variant_id, location_id, status);
