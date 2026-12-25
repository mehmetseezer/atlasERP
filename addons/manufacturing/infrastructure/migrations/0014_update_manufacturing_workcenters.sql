-- manufacturing · İş merkezleri: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE manufacturing_workcenters ADD COLUMN work_week TEXT NOT NULL DEFAULT 'five';
ALTER TABLE manufacturing_workcenters ADD COLUMN supplier_id TEXT;
ALTER TABLE manufacturing_workcenters ADD COLUMN lead_days INTEGER;
CREATE INDEX manufacturing_workcenters_supplier_id_ix ON manufacturing_workcenters (company_id, supplier_id);
