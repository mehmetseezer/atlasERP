import type { SecurityPermissionDecl } from '../../../app/core/security/security_synchronizer.ts'

export const salesPermissions: SecurityPermissionDecl[] = [
  {
    code: 'sales.order.read',
    name: 'Satış Siparişlerini Görüntüleme',
    category: 'Satış',
    description: 'Satış teklif ve sipariş listesini ve detaylarını görüntüleyebilir.',
  },
  {
    code: 'sales.order.create',
    name: 'Yeni Satış Siparişi Açma',
    category: 'Satış',
    description: 'Yeni satış teklifi veya siparişi oluşturabilir.',
  },
  {
    code: 'sales.order.write',
    name: 'Satış Siparişi Düzenleme',
    category: 'Satış',
    description: 'Satış siparişi detaylarını ve satırlarını güncelleyebilir.',
  },
  {
    code: 'sales.order.delete',
    name: 'Satış Siparişi Silme',
    category: 'Satış',
    description: 'Taslak durumundaki satış siparişlerini silebilir.',
  },
  {
    code: 'sales.order.confirm',
    name: 'Satış Siparişi Onaylama (Business Action)',
    category: 'Satış',
    description: 'Taslak satış siparişini resmi siparişe dönüştürüp onaylayabilir.',
  },
  {
    code: 'sales.order.cancel',
    name: 'Satış Siparişi İptal Etme (Business Action)',
    category: 'Satış',
    description: 'Satış siparişini iptal edebilir.',
  },
]

export default salesPermissions
