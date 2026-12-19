/**
 * Şablon roller (base kabul kriteri 1). Her yeni şirkete sistem yöneticisinin yanında yüklenir;
 * şirket bunları düzenleyebilir ya da silebilir. Yalnızca base izinlerini içerir; iş modülleri
 * kurulduğunda kendi izinlerini rollere yönetici ekler.
 */
export interface RoleTemplate {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly permissions: readonly string[]
}

const READ = [
  'base.company.read',
  'base.user.read',
  'base.role.read',
  'base.master-data.read',
  'base.currency.read',
  'base.tax.read',
] as const

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    key: 'company_admin',
    name: 'Şirket yöneticisi',
    description: 'Bu şirketin kullanıcıları, rolleri, ana verisi, onay kuralları ve ayarları.',
    permissions: [
      ...READ,
      'base.company.manage',
      'base.user.manage',
      'base.role.manage',
      'base.master-data.manage',
      'base.currency.manage',
      'base.tax.manage',
      'base.sequence.manage',
      'base.settings.manage',
      'base.custom-field.manage',
      'base.audit.read',
      'base.approval-rule.manage',
      'base.approval.read',
      'base.approval.read-all',
      'base.delegation.manage',
    ],
  },
  {
    key: 'approver',
    name: 'Onaylayıcı',
    description: 'Kendisine düşen onay taleplerini görür ve karar verir.',
    permissions: ['base.company.read', 'base.approval.read'],
  },
  {
    key: 'read_only',
    name: 'Salt okuma',
    description: 'Temel kayıtları görüntüler, değişiklik yapamaz.',
    permissions: [...READ, 'base.approval.read'],
  },
]
