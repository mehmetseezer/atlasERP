-- logistics · Sefer ekranındaki haritanın Google Maps Embed API anahtarı
ALTER TABLE logistics_settings ADD COLUMN map_key TEXT NOT NULL DEFAULT '';
