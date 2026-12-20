-- Maliyet kapanışı (Modül Kitapçığı stock, "Ekranlar" > Değerleme): dönem sonu stok değerinin kaydı.
CREATE TABLE stock_cost_closings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- YYYY-AA
  period TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_value TEXT NOT NULL,
  -- Depo bazında değer: [{ "warehouseId": "...", "warehouseCode": "...", "value": "..." }]
  warehouses TEXT NOT NULL DEFAULT '[]',
  closed_by TEXT,
  closed_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_cost_closings_period ON stock_cost_closings (company_id, period);
