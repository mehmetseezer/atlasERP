-- manufacturing · Fason operasyon ve fasoncudaki malzeme (elle yazıldı, ADR-0020)
-- Doluysa operasyon fasondur; değerler serbest bırakırken iş merkezinden ve rotadan kopyalanır
ALTER TABLE manufacturing_wo_operations ADD COLUMN supplier_id TEXT;
ALTER TABLE manufacturing_wo_operations ADD COLUMN service_variant_id TEXT;
-- Hizmetin birim maliyeti: önce fiyat listesinden, sipariş açılınca siparişten
ALTER TABLE manufacturing_wo_operations ADD COLUMN service_unit_cost TEXT NOT NULL DEFAULT '0.0000';
-- Doğrulanmamış sevk emrindeki ve fasoncuda duran (tüketilmemiş) miktar
ALTER TABLE manufacturing_wo_materials ADD COLUMN qty_shipping TEXT NOT NULL DEFAULT '0.000';
ALTER TABLE manufacturing_wo_materials ADD COLUMN qty_at_vendor TEXT NOT NULL DEFAULT '0.000';
ALTER TABLE manufacturing_work_orders ADD COLUMN subcontract_cost TEXT;
