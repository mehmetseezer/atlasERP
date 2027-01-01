-- logistics · İmzalı irsaliye ve düzenli işin son açılan günü (ADR-0078)
-- İmzalı irsaliyenin döndüğü gün
ALTER TABLE logistics_orders ADD COLUMN pod_on TEXT;
ALTER TABLE logistics_settings ADD COLUMN require_pod INTEGER NOT NULL DEFAULT 0;
-- Açılan son yükleme günü; önceki günler yeniden açılmaz
ALTER TABLE logistics_schedules ADD COLUMN opened_until TEXT;
