import type { SecurityRoleDecl } from '../../../app/core/security/security_synchronizer.ts'

export const salesRoles: SecurityRoleDecl[] = [
  {
    code: 'sales_user',
    name: 'Satış Temsilcisi (User)',
    addon: 'sales',
    description: 'Satış teklif ve siparişlerini oluşturabilir, okuyabilir ve müşteriye iletebilir.',
    permissions: [
      'sales.quotation.read',
      'sales.quotation.create',
      'sales.quotation.write',
      'sales.quotation.send',
      'sales.quotation.accept',
      'sales.order.read',
      'sales.order.create',
      'sales.order.write',
    ],
  },
  {
    code: 'sales_manager',
    name: 'Satış Yöneticisi (Manager)',
    addon: 'sales',
    description:
      'Tüm satış ve teklif süreçlerini yönetebilir, siparişleri onaylayabilir, kilitleyebilir ve iptal edebilir.',
    permissions: [
      'sales.quotation.read',
      'sales.quotation.create',
      'sales.quotation.write',
      'sales.quotation.delete',
      'sales.quotation.send',
      'sales.quotation.accept',
      'sales.order.read',
      'sales.order.create',
      'sales.order.write',
      'sales.order.delete',
      'sales.order.confirm',
      'sales.order.lock',
      'sales.order.cancel',
      'sales.order.cancel_confirmed',
    ],
  },
]

export default salesRoles
