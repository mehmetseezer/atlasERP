-- Genel ana veri (Base, "Genel ana veri"): ülke, il, ilçe, vergi dairesi, banka, ölçü birimi.
-- Hepsi global kapsamlıdır: her şirket aynı listeyi kullanır. Coğrafi listeler ve birimler
-- 0003 ile hazır gelir; vergi daireleri ve bankalar resmî kaynaktan ayrıca yüklenir.

CREATE TABLE base_countries (
  code TEXT PRIMARY KEY NOT NULL,
  alpha3 TEXT NOT NULL,
  numeric_code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

-- code: ISO 3166-2 (TR-34); Türkiye'de plaka koduyla aynı numarayı taşır.
CREATE TABLE base_cities (
  code TEXT PRIMARY KEY NOT NULL,
  country_code TEXT NOT NULL,
  plate_code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX base_cities_plate_uq ON base_cities (country_code, plate_code);

CREATE TABLE base_districts (
  id TEXT PRIMARY KEY NOT NULL,
  city_code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX base_districts_city_name_uq ON base_districts (city_code, name);

CREATE TABLE base_tax_offices (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  city_code TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_tax_offices_code_uq ON base_tax_offices (code);

CREATE TABLE base_banks (
  id TEXT PRIMARY KEY NOT NULL,
  eft_code TEXT NOT NULL,
  name TEXT NOT NULL,
  swift TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_banks_eft_uq ON base_banks (eft_code);

-- is_convertible = 0: kategori içindeki birimler arasında genel çevrim yapılmaz (ambalaj, dönem).
CREATE TABLE base_uom_categories (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  sequence INTEGER NOT NULL DEFAULT 0,
  is_convertible INTEGER NOT NULL DEFAULT 1
);

-- code: UN/ECE Recommendation 20 (e-Fatura birim kodu). 1 birim = factor_numerator / factor_denominator
-- referans birim; oran tam sayı kesirle tutulur (float yok). rounding: ondalık basamak sayısı.
CREATE TABLE base_uoms (
  code TEXT PRIMARY KEY NOT NULL,
  category_code TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  factor_numerator INTEGER NOT NULL DEFAULT 1,
  factor_denominator INTEGER NOT NULL DEFAULT 1,
  is_reference INTEGER NOT NULL DEFAULT 0,
  rounding INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX base_uoms_category_idx ON base_uoms (category_code);
