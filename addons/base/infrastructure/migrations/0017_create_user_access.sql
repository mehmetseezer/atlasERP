-- Kullanıcı bazlı yetki (ADR-0036): role ek olarak kişiye verilen ya da kişiden alınan izinler ve hangi
-- kullanıcının hangi modülün yetkilerini dağıtabileceği. Kimlik sağlayıcısı şirket bağlamı açılmadan
-- okuduğu için globaldir; satırlar company_id kolonunu açıkça taşır.
CREATE TABLE base_user_permissions (
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  effect TEXT NOT NULL,
  PRIMARY KEY (user_id, company_id, permission)
);

CREATE TABLE base_access_delegates (
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  module TEXT NOT NULL,
  PRIMARY KEY (user_id, company_id, module)
);
