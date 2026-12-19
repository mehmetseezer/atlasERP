-- Stok bildirimleri (Modül Kitapçığı stock, "Bildirimler"): alıcılar, SKT uyarı süresi, sayım farkı eşiği.
ALTER TABLE stock_settings ADD COLUMN alert_user_ids TEXT NOT NULL DEFAULT '';
ALTER TABLE stock_settings ADD COLUMN expiry_alert_days INTEGER NOT NULL DEFAULT 30;
-- Mutlak sayım farkı değeri (ölçek 2) bu tutarı aşarsa bildirim; boş = kapalı.
ALTER TABLE stock_settings ADD COLUMN count_alert_value TEXT NOT NULL DEFAULT '';
