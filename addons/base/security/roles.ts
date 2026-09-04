import type { SecurityRoleDecl } from '../../../app/core/security/security_synchronizer.ts'

export const baseRoles: SecurityRoleDecl[] = [
  {
    code: 'base_user',
    name: 'Temel Kullanıcı',
    addon: 'base',
    description: 'Cari kartları ve temel ana verileri görüntüleyebilir.',
    permissions: ['base.partner.read', 'base.sequence.read'],
  },
  {
    code: 'base_manager',
    name: 'Ana Veri Yöneticisi',
    addon: 'base',
    description: 'Cari kartları, adresleri ve numara sayaçlarını yönetebilir.',
    permissions: [
      'base.partner.read',
      'base.partner.create',
      'base.partner.write',
      'base.partner.delete',
      'base.sequence.read',
      'base.sequence.write',
    ],
  },
]

export default baseRoles
