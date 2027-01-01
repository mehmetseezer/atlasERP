-- purchase modülü (ADR-0072): tedarikçiyle işin takibi.
-- Sipariş: tedarikçiye iletildiği an ve kişi, tedarikçinin teyidi ve söz verdiği teslim günü. Talep edilen `expected_date`
-- değişmez: tedarikçi puanı ilk istenen güne göre ölçülür.
ALTER TABLE purchase_orders ADD COLUMN sent_at TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN sent_to TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN acknowledged_at TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN promised_date TEXT NOT NULL DEFAULT '';

-- Kalem bazında kazanan: tekliflerin siparişe dönen satırları.
ALTER TABLE purchase_bid_lines ADD COLUMN is_awarded INTEGER NOT NULL DEFAULT 0;
-- Teklif isteğinin e-postayla gittiği tedarikçiler (JSON dizi).
ALTER TABLE purchase_rfqs ADD COLUMN mailed_supplier_ids TEXT NOT NULL DEFAULT '[]';

-- Sipariş iletildikten kaç gün sonra teyit aranır.
ALTER TABLE purchase_settings ADD COLUMN ack_days INTEGER NOT NULL DEFAULT 2;
