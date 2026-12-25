-- hr · Şifreli kimlik bilgileri (üreten: atlas make:migration)
-- Kurallar (Mimari Kitapçık 5.7, 7.3): yalnızca "hr_" önekli tablolara dokunun; yeni tabloyu
-- module.json data.tables listesine ekleyin; şirket kapsamlı tabloda company_id TEXT NOT NULL ve
-- company_id ile başlayan bir indeks olsun. Taşınabilir türler: TEXT, INTEGER. Denetim: atlas module:validate

CREATE TABLE hr_employee_identities (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  -- Değerler uygulamada şifrelenir; national_id_index mükerrer TCKN denetimi için kör indekstir.
  national_id TEXT NOT NULL DEFAULT '',
  national_id_index TEXT,
  iban TEXT NOT NULL DEFAULT '',
  disability_degree TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_employee_identities_employee_uq ON hr_employee_identities (company_id, employee_id);
CREATE UNIQUE INDEX hr_employee_identities_national_id_uq ON hr_employee_identities (company_id, national_id_index);
-- Aynı kıdem yılı iki kez hak edilmez; aynı anda tek istihdam dönemi çalışır (kural 9).
CREATE UNIQUE INDEX hr_leave_entitlements_seniority_uq ON hr_leave_entitlements (company_id, employee_id, seniority_year) WHERE source = 'seniority';
CREATE UNIQUE INDEX hr_employments_active_uq ON hr_employments (company_id, employee_id) WHERE status = 'active';
CREATE UNIQUE INDEX hr_employees_user_uq ON hr_employees (company_id, user_id) WHERE user_id IS NOT NULL;
