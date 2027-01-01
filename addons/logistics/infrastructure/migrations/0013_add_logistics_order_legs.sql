-- logistics · Ayaklar: bir iş birden çok araçla taşınınca her parça, ana işe bağlı ayrı bir taşıma işi satırıdır (ADR-0076)
ALTER TABLE logistics_orders ADD COLUMN parent_id TEXT REFERENCES logistics_orders (id);
ALTER TABLE logistics_orders ADD COLUMN leg_no INTEGER NOT NULL DEFAULT 0;
-- collect: toplama (depoya çekme), main: teslimat, return: dönüş
ALTER TABLE logistics_orders ADD COLUMN leg_kind TEXT CHECK (leg_kind IN ('collect', 'main', 'return'));
ALTER TABLE logistics_orders ADD COLUMN has_legs INTEGER NOT NULL DEFAULT 0;
-- İstenen kasa
ALTER TABLE logistics_orders ADD COLUMN box TEXT;
-- Son teslimin sonucu; ara durakların sonucu stops içindedir
ALTER TABLE logistics_orders ADD COLUMN delivery_result TEXT CHECK (delivery_result IN ('ok', 'short', 'damaged', 'rejected'));
ALTER TABLE logistics_orders ADD COLUMN delivery_note TEXT NOT NULL DEFAULT '';
CREATE INDEX logistics_orders_parent_id_ix ON logistics_orders (company_id, parent_id, leg_no);
