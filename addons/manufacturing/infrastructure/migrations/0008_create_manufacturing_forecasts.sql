-- manufacturing · Satış tahminleri (üreten: atlas make:entity)
CREATE TABLE manufacturing_forecasts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX manufacturing_forecasts_company_ix ON manufacturing_forecasts (company_id);
CREATE INDEX manufacturing_forecasts_variant_id_ix ON manufacturing_forecasts (company_id, variant_id);
CREATE INDEX manufacturing_forecasts_warehouse_id_ix ON manufacturing_forecasts (company_id, warehouse_id);
CREATE TABLE manufacturing_forecast_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  forecast_id TEXT NOT NULL REFERENCES manufacturing_forecasts (id),
  sequence INTEGER NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL
);
CREATE INDEX manufacturing_forecast_lines_forecast_id_ix ON manufacturing_forecast_lines (company_id, forecast_id, sequence);
