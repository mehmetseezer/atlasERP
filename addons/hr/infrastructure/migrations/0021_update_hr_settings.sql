-- hr · İnsan kaynakları ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE hr_settings ADD COLUMN expense_payment_days INTEGER NOT NULL DEFAULT 7;
