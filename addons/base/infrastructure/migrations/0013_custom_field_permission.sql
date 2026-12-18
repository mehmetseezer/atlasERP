-- Özel alan yönetimi izni (ADR-0010): mevcut "Şirket yöneticisi" şablon rollerine eklenir.
INSERT INTO base_role_permissions (role_id, permission)
SELECT r.id, 'base.custom-field.manage' FROM base_roles r
WHERE r.template_key = 'company_admin'
  AND NOT EXISTS (SELECT 1 FROM base_role_permissions p WHERE p.role_id = r.id AND p.permission = 'base.custom-field.manage');
