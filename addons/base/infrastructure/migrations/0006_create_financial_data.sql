-- Finansal ana veri (Base, "Finansal ana veri"): para birimi, döviz kuru, vergi, ödeme ve teslim koşulu.
--
-- Global listeler (para birimi, GİB vergi kodları, istisna ve tevkifat kodları, teslim koşulları)
-- 0007 ve sonrasıyla hazır gelir. Döviz kurları da globaldir: TCMB kuru bütün şirketler için
-- aynıdır. Vergi ve ödeme koşulları şirkete aittir (company_id); şirket kurulurken varsayılanları
-- yüklenir.

CREATE TABLE base_currencies (
  code TEXT PRIMARY KEY NOT NULL,
  numeric_code TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  minor_units INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- rate: 1 birim yabancı paranın TL karşılığı, 10^6 ölçekli tam sayı (51.2131 → 51213100).
-- TCMB'nin 100 birim için verdiği kurlar (JPY) 1 birime indirgenerek yazılır.
-- source: tcmb | manual. Aynı gün ve tür için ikisi birlikte durabilir; elle girilen öncelikli.
CREATE TABLE base_currency_rates (
  id TEXT PRIMARY KEY NOT NULL,
  currency_code TEXT NOT NULL,
  rate_date TEXT NOT NULL,
  type TEXT NOT NULL,
  rate INTEGER NOT NULL,
  source TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_currency_rates_uq ON base_currency_rates (currency_code, rate_date, type, source);
CREATE INDEX base_currency_rates_date_idx ON base_currency_rates (rate_date);

CREATE TABLE base_tax_codes (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);

-- GİB UBL-TR kod listesi. type: vat_partial (KDV kısmi istisna) | vat_full (KDV tam istisna)
-- | vat_other (diğer işlem türü) | excise (ÖTV istisna) | accommodation (konaklama vergisi istisna)
-- | special_base (özel matrah) | export_registered (ihraç kayıtlı satış)
CREATE TABLE base_tax_exemptions (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

-- KDV tevkifatı iş türleri; oran pay/payda (ör. 5/10).
CREATE TABLE base_withholding_types (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  numerator INTEGER NOT NULL,
  denominator INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE base_incoterms (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  transport TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

-- type: vat | withholding_vat | special_consumption | stamp | income_withholding | communication | accommodation
-- Oran pay/payda olarak tutulur (KDV %20 → 20/100, tevkifat 5/10). Oran değiştirilemez:
-- yeni geçerlilik tarihli kayıt eklenir (iş kuralı 6). valid_to boşsa süresizdir.
CREATE TABLE base_taxes (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  rate_numerator INTEGER NOT NULL,
  rate_denominator INTEGER NOT NULL,
  scope TEXT NOT NULL,
  gib_code TEXT NOT NULL DEFAULT '',
  exemption_code TEXT NOT NULL DEFAULT '',
  withholding_code TEXT NOT NULL DEFAULT '',
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL DEFAULT '',
  replaced_by_id TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX base_taxes_company_idx ON base_taxes (company_id, type);

CREATE TABLE base_payment_terms (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_payment_terms_name_uq ON base_payment_terms (company_id, name);

-- percent: 10^2 ölçekli yüzde (50,00 → 5000); bir koşulun satırları toplamı 10000.
-- days: belge tarihinden itibaren gün; day_of_month > 0 ise vade o günden sonraki ilk ayın o gününe kaydırılır.
CREATE TABLE base_payment_term_lines (
  id TEXT PRIMARY KEY NOT NULL,
  term_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  percent INTEGER NOT NULL,
  days INTEGER NOT NULL DEFAULT 0,
  day_of_month INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX base_payment_term_lines_term_idx ON base_payment_term_lines (term_id);
