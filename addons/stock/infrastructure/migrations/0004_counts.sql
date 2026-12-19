-- stock · Sayım (üreten: atlas make:migration)
-- Kurallar (Mimari Kitapçık 5.7, 7.3): yalnızca "stock_" önekli tablolara dokunun; yeni tabloyu
-- module.json data.tables listesine ekleyin; şirket kapsamlı tabloda company_id TEXT NOT NULL ve
-- company_id ile başlayan bir indeks olsun. Taşınabilir türler: TEXT, INTEGER. Denetim: atlas module:validate
--
-- Dördüncü dilim: stok sayımı (Modül Kitapçığı stock, iş kuralı 11, kabul 6). Sayım bir kök
-- lokasyonun alt ağacını kapsar; `product` türünde yalnızca seçilen ürünler sayılır.
CREATE TABLE stock_counts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('full', 'cycle', 'product')),
  variant_ids TEXT NOT NULL DEFAULT '[]',
  count_date TEXT NOT NULL,
  freeze INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'review', 'done', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX stock_counts_number_uq ON stock_counts (company_id, number);
CREATE INDEX stock_counts_status ON stock_counts (company_id, status);

CREATE TABLE stock_count_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  count_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  lot_id TEXT,
  -- Sayım başladığındaki miktar; sonraki hareketler farka girmez (iş kuralı 11)
  qty_expected TEXT NOT NULL,
  qty_counted TEXT,
  counted_by TEXT,
  move_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX stock_count_lines_count ON stock_count_lines (company_id, count_id);
CREATE INDEX stock_count_lines_variant ON stock_count_lines (company_id, variant_id);
