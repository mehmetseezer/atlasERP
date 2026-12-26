-- assets · Sabit kıymetler: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE assets_assets ADD COLUMN cost_adjustment TEXT DEFAULT '0';
ALTER TABLE assets_assets ADD COLUMN accumulated_adjustment TEXT DEFAULT '0';
ALTER TABLE assets_assets ADD COLUMN prorata INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assets_assets ADD COLUMN barcode TEXT NOT NULL DEFAULT '';
