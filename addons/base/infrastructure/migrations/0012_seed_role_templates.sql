-- Şablon roller (base kabul kriteri 1): bu sürümden önce kurulmuş şirketlere de yüklenir.
-- Yeni şirketlerde aynı roller kodla (domain/role-templates.ts) açılır. Aynı ada sahip rol varsa atlanır.

INSERT INTO base_roles (id, company_id, name, description, template_key, is_system_admin, version, created_at, updated_at)
SELECT 'tpl-' || c.id || '-company-admin', c.id, 'Şirket yöneticisi', 'Bu şirketin kullanıcıları, rolleri, ana verisi, onay kuralları ve ayarları.', 'company_admin', 0, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z'
FROM base_companies c
WHERE NOT EXISTS (SELECT 1 FROM base_roles r WHERE r.company_id = c.id AND (r.template_key = 'company_admin' OR r.name = 'Şirket yöneticisi'));

INSERT INTO base_role_permissions (role_id, permission)
SELECT r.id, p.permission FROM base_roles r
CROSS JOIN (SELECT 'base.company.read' AS permission UNION ALL SELECT 'base.user.read' AS permission UNION ALL SELECT 'base.role.read' AS permission UNION ALL SELECT 'base.master-data.read' AS permission UNION ALL SELECT 'base.currency.read' AS permission UNION ALL SELECT 'base.tax.read' AS permission UNION ALL SELECT 'base.company.manage' AS permission UNION ALL SELECT 'base.user.manage' AS permission UNION ALL SELECT 'base.role.manage' AS permission UNION ALL SELECT 'base.master-data.manage' AS permission UNION ALL SELECT 'base.currency.manage' AS permission UNION ALL SELECT 'base.tax.manage' AS permission UNION ALL SELECT 'base.sequence.manage' AS permission UNION ALL SELECT 'base.settings.manage' AS permission UNION ALL SELECT 'base.audit.read' AS permission UNION ALL SELECT 'base.approval-rule.manage' AS permission UNION ALL SELECT 'base.approval.read' AS permission UNION ALL SELECT 'base.approval.read-all' AS permission) p
WHERE r.id LIKE 'tpl-%-company-admin'
  AND NOT EXISTS (SELECT 1 FROM base_role_permissions x WHERE x.role_id = r.id AND x.permission = p.permission);

INSERT INTO base_roles (id, company_id, name, description, template_key, is_system_admin, version, created_at, updated_at)
SELECT 'tpl-' || c.id || '-approver', c.id, 'Onaylayıcı', 'Kendisine düşen onay taleplerini görür ve karar verir.', 'approver', 0, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z'
FROM base_companies c
WHERE NOT EXISTS (SELECT 1 FROM base_roles r WHERE r.company_id = c.id AND (r.template_key = 'approver' OR r.name = 'Onaylayıcı'));

INSERT INTO base_role_permissions (role_id, permission)
SELECT r.id, p.permission FROM base_roles r
CROSS JOIN (SELECT 'base.company.read' AS permission UNION ALL SELECT 'base.approval.read' AS permission) p
WHERE r.id LIKE 'tpl-%-approver'
  AND NOT EXISTS (SELECT 1 FROM base_role_permissions x WHERE x.role_id = r.id AND x.permission = p.permission);

INSERT INTO base_roles (id, company_id, name, description, template_key, is_system_admin, version, created_at, updated_at)
SELECT 'tpl-' || c.id || '-read-only', c.id, 'Salt okuma', 'Temel kayıtları görüntüler, değişiklik yapamaz.', 'read_only', 0, 1, '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z'
FROM base_companies c
WHERE NOT EXISTS (SELECT 1 FROM base_roles r WHERE r.company_id = c.id AND (r.template_key = 'read_only' OR r.name = 'Salt okuma'));

INSERT INTO base_role_permissions (role_id, permission)
SELECT r.id, p.permission FROM base_roles r
CROSS JOIN (SELECT 'base.company.read' AS permission UNION ALL SELECT 'base.user.read' AS permission UNION ALL SELECT 'base.role.read' AS permission UNION ALL SELECT 'base.master-data.read' AS permission UNION ALL SELECT 'base.currency.read' AS permission UNION ALL SELECT 'base.tax.read' AS permission UNION ALL SELECT 'base.approval.read' AS permission) p
WHERE r.id LIKE 'tpl-%-read-only'
  AND NOT EXISTS (SELECT 1 FROM base_role_permissions x WHERE x.role_id = r.id AND x.permission = p.permission);
