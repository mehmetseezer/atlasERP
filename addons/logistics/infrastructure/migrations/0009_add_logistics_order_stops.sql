-- logistics · Taşıma işinin ara durakları (sıralı JSON listesi)
ALTER TABLE logistics_orders ADD COLUMN stops TEXT NOT NULL DEFAULT '[]';
