-- logistics · İşin depomuzdaki kaydı: yön (in, out), depo, malın sahibi ve malların listesi (sıralı JSON)
ALTER TABLE logistics_orders ADD COLUMN depot TEXT CHECK (depot IN ('in', 'out'));
ALTER TABLE logistics_orders ADD COLUMN warehouse_id TEXT;
ALTER TABLE logistics_orders ADD COLUMN goods_owner TEXT NOT NULL DEFAULT 'customer' CHECK (goods_owner IN ('customer', 'own'));
ALTER TABLE logistics_orders ADD COLUMN goods TEXT NOT NULL DEFAULT '[]';
-- Stok modülünde açılan emir; emir yoksa boş
ALTER TABLE logistics_orders ADD COLUMN depot_transfer_id TEXT;
ALTER TABLE logistics_orders ADD COLUMN depot_transfer_no TEXT NOT NULL DEFAULT '';
