-- Satış işinin takibi (ADR-0070).
-- Teklif: gönderildiği an, müşterinin yeniden aranacağı gün ve son görüşme notu.
ALTER TABLE sales_quotations ADD COLUMN sent_at TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_quotations ADD COLUMN follow_up_date TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_quotations ADD COLUMN follow_up_note TEXT NOT NULL DEFAULT '';
CREATE INDEX sales_quotations_follow_up_ix ON sales_quotations (company_id, follow_up_date);

-- Sipariş: onay yetkisi olmayan temsilcinin hazır dediği an ve kişi. Taslak kalır, onaylayacak kişinin listesine düşer.
ALTER TABLE sales_orders ADD COLUMN submitted_at TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_orders ADD COLUMN submitted_by TEXT;

-- Gönderilen teklifin kaç gün sonra takip edileceği.
ALTER TABLE sales_settings ADD COLUMN follow_up_days INTEGER NOT NULL DEFAULT 3;
