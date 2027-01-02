-- logistics · Müşteri takip bağlantısı, şoför konumu, tehlikeli madde ve taşıma talimatı (ADR-0080)
-- Tehlikeli maddenin UN numarası; boşsa yük tehlikeli madde değildir
ALTER TABLE logistics_orders ADD COLUMN un_no TEXT NOT NULL DEFAULT '';
-- Müşteriye verilen takip bağlantısının anahtarı; kapalıysa boş
ALTER TABLE logistics_orders ADD COLUMN tracking_token TEXT NOT NULL DEFAULT '';
-- Şoförün paylaştığı son konum; sefer kapanınca silinir
ALTER TABLE logistics_trips ADD COLUMN position_lat TEXT;
ALTER TABLE logistics_trips ADD COLUMN position_lng TEXT;
ALTER TABLE logistics_trips ADD COLUMN position_at TEXT;
-- U-ETDS bildirim numarası
ALTER TABLE logistics_trips ADD COLUMN uetds_no TEXT NOT NULL DEFAULT '';
ALTER TABLE logistics_settings ADD COLUMN instruction_terms TEXT NOT NULL DEFAULT '';
