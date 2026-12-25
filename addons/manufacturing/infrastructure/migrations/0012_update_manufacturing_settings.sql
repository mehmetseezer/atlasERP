-- manufacturing · Üretim ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE manufacturing_settings ADD COLUMN shopfloor_sign_in TEXT NOT NULL DEFAULT 'user';
