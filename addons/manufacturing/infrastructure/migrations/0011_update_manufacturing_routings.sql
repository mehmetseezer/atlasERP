-- manufacturing · Rotalar: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE manufacturing_routing_lines ADD COLUMN service_variant_id TEXT;
CREATE INDEX manufacturing_routing_lines_service_variant_id_ix ON manufacturing_routing_lines (company_id, service_variant_id);
