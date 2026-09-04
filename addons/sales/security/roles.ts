import type { SecurityRoleDecl } from '../../../app/core/security/security_synchronizer.ts'

export const salesRoles: SecurityRoleDecl[] = [
  {
    code: 'sales_user',
    name: 'Satış Temsilcisi (User)',
    addon: 'sales',
    description: 'Satış siparişlerini oluşturabilir, okuyabilir ve düzenleyebilir.',
    permissions: [
      'sales.order.read',
      'sales.order.create',
      'sales.order.write',
    ],
  },
  {
    code: 'sales_manager',
    name: 'Satış Yöneticisi (Manager)',
    addon: 'sales',
    description: 'Tüm satış işlemlerini yürütebilir, siparişleri onaylayabilir ve silebilir.',
    permissions: [
      'sales.order.read',
      'sales.order.create',
      'sales.order.write',
      'sales.order.delete',
      'sales.order.confirm',
      'sales.order.cancel',
    ],
  },
]

export default salesRoles
