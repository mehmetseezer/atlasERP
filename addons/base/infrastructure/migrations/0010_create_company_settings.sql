-- Şirket ayarları (Base, "Kurulum · Şirket ayarları"): şirket başına anahtar–değer.
-- Tanımlar ve varsayılanlar kodda (domain/settings.ts); burada yalnızca değiştirilen değerler durur.
CREATE TABLE base_settings (
  company_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (company_id, key)
);
