-- crm · Adaylar: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE crm_leads ADD COLUMN industry TEXT;
ALTER TABLE crm_leads ADD COLUMN company_size TEXT;
ALTER TABLE crm_leads ADD COLUMN message TEXT NOT NULL DEFAULT '';
