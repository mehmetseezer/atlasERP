-- crm · Aşamalar: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE crm_stages ADD COLUMN requires_revenue INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_stages ADD COLUMN requires_close INTEGER NOT NULL DEFAULT 0;
