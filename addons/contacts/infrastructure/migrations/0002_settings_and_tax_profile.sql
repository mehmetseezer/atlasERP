-- Cari ayarları (Modül Kitapçığı contacts, "Ayarlar" ve "Bildirimler") ve vergi profilinde
-- belirlenmiş alıcı işareti (GetPartnerTaxProfile: tevkifat uygulanacak alıcı mı).
ALTER TABLE contacts_partners ADD COLUMN is_designated_buyer INTEGER NOT NULL DEFAULT 0;

CREATE TABLE contacts_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  require_phone INTEGER NOT NULL DEFAULT 0,
  require_email INTEGER NOT NULL DEFAULT 0,
  duplicate_by_name INTEGER NOT NULL DEFAULT 1,
  duplicate_by_phone INTEGER NOT NULL DEFAULT 1,
  duplicate_by_email INTEGER NOT NULL DEFAULT 1,
  default_credit_limit TEXT,
  default_credit_currency TEXT,
  risk_behavior TEXT NOT NULL DEFAULT 'warn',
  risk_notify_user_ids TEXT NOT NULL DEFAULT '',
  duplicate_owner_user_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX contacts_settings_company ON contacts_settings (company_id);
