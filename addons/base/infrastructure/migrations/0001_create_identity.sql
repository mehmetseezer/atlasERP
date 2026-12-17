-- Kimlik tabloları (Base, PDF 7.5, ADR-0008). Kimlik sağlayıcısı şirket
-- bağlamı açılmadan (oturum çözümü, şirket değiştirme) okuduğu için hepsi
-- global kapsamlıdır; şirket bazındaki satırlar company_id kolonunu açıkça taşır.
CREATE TABLE base_companies (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  trade_name TEXT NOT NULL DEFAULT '',
  tax_number TEXT NOT NULL DEFAULT '',
  tax_office TEXT NOT NULL DEFAULT '',
  mersis_no TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL DEFAULT 'TRY',
  country_code TEXT NOT NULL DEFAULT 'TR',
  timezone TEXT NOT NULL DEFAULT 'Europe/Istanbul',
  fiscal_year_start INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_companies_code_uq ON base_companies (code);

CREATE TABLE base_users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'tr',
  timezone TEXT NOT NULL DEFAULT 'Europe/Istanbul',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_users_email_uq ON base_users (email_normalized);

CREATE TABLE base_user_companies (
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, company_id)
);
CREATE INDEX base_user_companies_company_idx ON base_user_companies (company_id);

CREATE TABLE base_roles (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  template_key TEXT NOT NULL DEFAULT '',
  is_system_admin INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX base_roles_name_uq ON base_roles (company_id, name);

CREATE TABLE base_role_permissions (
  role_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE base_user_roles (
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX base_user_roles_lookup_idx ON base_user_roles (user_id, company_id);
CREATE INDEX base_user_roles_role_idx ON base_user_roles (role_id);
