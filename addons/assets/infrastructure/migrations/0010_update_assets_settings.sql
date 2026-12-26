-- assets · Sabit kıymet ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE assets_settings ADD COLUMN prorata_all INTEGER NOT NULL DEFAULT 0;
