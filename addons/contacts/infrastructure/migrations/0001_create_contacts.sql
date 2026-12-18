-- contacts modülü (Modül Kitapçığı contacts, "Varlıklar"): cari kartı, adres, iletişim kişisi,
-- banka hesabı ve cari grupları. Kredi limiti tanımı ve risk durumu kartta tutulur.
CREATE TABLE contacts_groups (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX contacts_groups_code_uq ON contacts_groups (company_id, code);

CREATE TABLE contacts_partners (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  tax_number TEXT NOT NULL DEFAULT '',
  national_id TEXT NOT NULL DEFAULT '',
  tax_office_id TEXT,
  foreign_tax_id TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL,
  is_customer INTEGER NOT NULL DEFAULT 0,
  is_supplier INTEGER NOT NULL DEFAULT 0,
  is_prospect INTEGER NOT NULL DEFAULT 0,
  group_id TEXT,
  sales_rep_user_id TEXT,
  currency_code TEXT,
  payment_term_customer_id TEXT,
  payment_term_supplier_id TEXT,
  incoterm TEXT,
  credit_limit TEXT,
  credit_limit_currency TEXT,
  risk_status TEXT NOT NULL DEFAULT 'normal',
  blocked_reason TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  mersis_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX contacts_partners_code_uq ON contacts_partners (company_id, code);
CREATE INDEX contacts_partners_tax_number_idx ON contacts_partners (company_id, tax_number);
CREATE INDEX contacts_partners_national_id_idx ON contacts_partners (company_id, national_id);
CREATE INDEX contacts_partners_name_idx ON contacts_partners (company_id, name);

CREATE TABLE contacts_addresses (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL DEFAULT '',
  district_id TEXT,
  city_code TEXT,
  postal_code TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  delivery_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX contacts_addresses_partner_idx ON contacts_addresses (company_id, partner_id);

CREATE TABLE contacts_people (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0,
  roles TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX contacts_people_partner_idx ON contacts_people (company_id, partner_id);

CREATE TABLE contacts_bank_accounts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  bank_id TEXT,
  branch_name TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL,
  account_no TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX contacts_bank_accounts_partner_idx ON contacts_bank_accounts (company_id, partner_id);
