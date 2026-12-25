-- pos · Perakende ayarları (üreten: atlas make:settings)
CREATE TABLE pos_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  stock_timing TEXT NOT NULL,
  allow_negative_stock INTEGER NOT NULL DEFAULT 0,
  discount_limit TEXT NOT NULL,
  difference_limit TEXT NOT NULL,
  return_without_receipt INTEGER NOT NULL DEFAULT 0,
  offline_hours INTEGER NOT NULL,
  post_invoice INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX pos_settings_uq ON pos_settings (company_id);
