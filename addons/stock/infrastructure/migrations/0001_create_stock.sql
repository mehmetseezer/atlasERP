-- stock · birinci dilim: depo, lokasyon ağacı ve stok ayarları (Modül Kitapçığı stock, "Varlıklar").
-- İskelet `atlas module:new stock` ve `atlas make:entity` ile üretildi; tablolar kitapçığa göre genişletildi.

CREATE TABLE stock_warehouses (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'main' CHECK (type IN ('main', 'store', 'transit', 'consignment')),
  address TEXT NOT NULL DEFAULT '',
  -- MVP tek adımlı akışı çalıştırır; iki/üç adım v1.1 (kitapçık "Sürüm aşamaları").
  delivery_steps INTEGER NOT NULL DEFAULT 1 CHECK (delivery_steps IN (1, 2, 3)),
  receipt_steps INTEGER NOT NULL DEFAULT 1 CHECK (receipt_steps IN (1, 2, 3)),
  -- Deponun ana iç lokasyonu (oluşturulurken açılır; kabul ve sevk varsayılanı).
  stock_location_id TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_warehouses_code_uq ON stock_warehouses (company_id, code);

CREATE TABLE stock_locations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Sanal lokasyonlar (tedarikçi, müşteri, üretim, fire, sayım farkı) şirket düzeyindedir: depo yok.
  warehouse_id TEXT,
  parent_id TEXT,
  code TEXT NOT NULL,
  -- Tam yol kodu (MRK/A/01); şirket içinde benzersiz.
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  usage TEXT NOT NULL CHECK (usage IN ('internal', 'supplier', 'customer', 'production', 'scrap', 'inventory_loss', 'transit', 'quarantine')),
  -- Sistemin açtığı lokasyonun anahtarı (sanal: supplier, customer, ...; depo kökü: stock). Silinemez.
  system_key TEXT,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  barcode TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_locations_path_uq ON stock_locations (company_id, path);
CREATE INDEX stock_locations_warehouse ON stock_locations (company_id, warehouse_id);
CREATE INDEX stock_locations_parent ON stock_locations (company_id, parent_id);

CREATE TABLE stock_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  negative_stock INTEGER NOT NULL DEFAULT 0,
  cost_basis TEXT NOT NULL DEFAULT 'company' CHECK (cost_basis IN ('company', 'warehouse')),
  -- Kategori bazında seçilmeyen ürünler için; LIFO bilerek yok (iş kuralı 7).
  default_cost_method TEXT NOT NULL DEFAULT 'average' CHECK (default_cost_method IN ('average', 'fifo', 'standard')),
  delivery_steps INTEGER NOT NULL DEFAULT 1 CHECK (delivery_steps IN (1, 2, 3)),
  receipt_steps INTEGER NOT NULL DEFAULT 1 CHECK (receipt_steps IN (1, 2, 3)),
  auto_reserve TEXT NOT NULL DEFAULT 'on_delivery' CHECK (auto_reserve IN ('on_confirm', 'on_delivery', 'manual')),
  fefo INTEGER NOT NULL DEFAULT 0,
  count_freeze INTEGER NOT NULL DEFAULT 1,
  barcode_required INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_settings_company ON stock_settings (company_id);
