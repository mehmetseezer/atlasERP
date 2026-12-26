-- project · Projeler: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE project_projects ADD COLUMN contract_amount TEXT;
ALTER TABLE project_projects ADD COLUMN sales_order_ref TEXT NOT NULL DEFAULT '';
