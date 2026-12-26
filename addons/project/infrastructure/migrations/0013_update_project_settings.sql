-- project · Proje ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE project_settings ADD COLUMN link_rule TEXT NOT NULL DEFAULT 'block';
ALTER TABLE project_settings ADD COLUMN weekly_hours INTEGER NOT NULL DEFAULT 45;
ALTER TABLE project_settings ADD COLUMN project_from_order INTEGER NOT NULL DEFAULT 0;
