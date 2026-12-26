-- helpdesk · Destek ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE helpdesk_settings ADD COLUMN send_survey INTEGER NOT NULL DEFAULT 0;
