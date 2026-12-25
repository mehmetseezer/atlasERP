-- Üretime çıkış ve üretimden giriş kendi hesap rolüyle değerlenir (Modül Kitapçığı 17: 710/720/730 → 151/152).
-- SQLite CHECK kısıtı değiştirilemediği için kolon yenisiyle değiştirilir.
ALTER TABLE stock_valuations ADD COLUMN next_role TEXT NOT NULL DEFAULT 'inventory'
  CHECK (next_role IN ('inventory', 'cogs', 'variance', 'scrap', 'production'));
UPDATE stock_valuations SET next_role = account_role;
ALTER TABLE stock_valuations DROP COLUMN account_role;
ALTER TABLE stock_valuations RENAME COLUMN next_role TO account_role;
