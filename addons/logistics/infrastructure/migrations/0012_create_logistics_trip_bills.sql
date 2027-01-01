-- logistics · Seferin nakliyeci faturaları: bir fatura birden çok seferi karşılayabilir (ADR-0075)
CREATE TABLE logistics_trip_bills (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  trip_id TEXT NOT NULL REFERENCES logistics_trips (id),
  invoice_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('purchase', 'purchase_return')),
  state TEXT NOT NULL CHECK (state IN ('draft', 'posted')),
  number TEXT NOT NULL DEFAULT '',
  -- Faturanın bu sefere düşen tutarı, KDV hariç TL
  amount TEXT NOT NULL,
  -- 1: nakliyeciden gelen fatura elle bağlandı, tutarı kullanıcı verdi
  linked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_trip_bills_uq ON logistics_trip_bills (company_id, invoice_id, trip_id);
CREATE INDEX logistics_trip_bills_trip_ix ON logistics_trip_bills (company_id, trip_id);
ALTER TABLE logistics_trips ADD COLUMN bill_no TEXT NOT NULL DEFAULT '';
ALTER TABLE logistics_trips ADD COLUMN billed_amount TEXT;
ALTER TABLE logistics_trips ADD COLUMN bill_linked INTEGER NOT NULL DEFAULT 0;
