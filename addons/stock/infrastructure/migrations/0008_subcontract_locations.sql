-- stock · Fasoncudaki malzemenin lokasyonu (elle yazıldı, ADR-0019): malzeme şirketin malıdır, depodan sevk edilemez.
ALTER TABLE stock_locations ADD COLUMN partner_id TEXT;
CREATE UNIQUE INDEX stock_locations_partner_uq ON stock_locations (company_id, warehouse_id, partner_id) WHERE partner_id IS NOT NULL;
