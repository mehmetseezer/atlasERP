-- logistics · Ek ücretler, giderin kimden çıktığı, depoda bekleme ücreti ve sefer avansları (ADR-0077)
-- Müşteriye yansıtılan ek ücretler (JSON) ve toplamı, KDV hariç TL
ALTER TABLE logistics_orders ADD COLUMN charges TEXT NOT NULL DEFAULT '[]';
ALTER TABLE logistics_orders ADD COLUMN charges_total TEXT NOT NULL DEFAULT '0';
-- company: şirket ödedi, driver: şoför avansından, carrier: nakliyecinin faturasında
ALTER TABLE logistics_trip_lines ADD COLUMN paid_by TEXT NOT NULL DEFAULT 'company';
-- Nakliyecinin faturasına eklenecek giderlerin toplamı
ALTER TABLE logistics_trips ADD COLUMN carrier_extra TEXT NOT NULL DEFAULT '0';
ALTER TABLE logistics_settings ADD COLUMN storage_price TEXT NOT NULL DEFAULT '0';
ALTER TABLE logistics_settings ADD COLUMN storage_free_days INTEGER NOT NULL DEFAULT 0;
CREATE TABLE logistics_trip_advances (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  trip_id TEXT NOT NULL REFERENCES logistics_trips (id),
  payee TEXT NOT NULL CHECK (payee IN ('driver', 'carrier')),
  paid_on TEXT NOT NULL,
  amount TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  -- Nakliyeci avansında finanstaki ödeme; şoför avansının ödeme talebi kaydın kimliğiyle bulunur
  payment_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX logistics_trip_advances_trip_ix ON logistics_trip_advances (company_id, trip_id);
