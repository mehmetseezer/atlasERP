-- Vekâlet (Modül Kitapçığı base, iş kuralı 9; kabul kriteri 5): vekil, asıl kullanıcının onay
-- taleplerini tarih aralığında görür ve onun adına işlem yapar; asıl kullanıcı da görmeye devam eder.
CREATE TABLE base_delegations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  delegate_id TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  document_types TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX base_delegations_delegate_idx ON base_delegations (company_id, delegate_id, valid_to);
CREATE INDEX base_delegations_user_idx ON base_delegations (company_id, user_id);

-- Vekâlet yönetimi izni mevcut "Şirket yöneticisi" şablon rollerine eklenir.
INSERT INTO base_role_permissions (role_id, permission)
SELECT r.id, 'base.delegation.manage' FROM base_roles r
WHERE r.template_key = 'company_admin'
  AND NOT EXISTS (SELECT 1 FROM base_role_permissions p WHERE p.role_id = r.id AND p.permission = 'base.delegation.manage');
