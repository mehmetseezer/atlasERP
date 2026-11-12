import type { SecurityPermissionDecl } from '../../../app/core/security/security_synchronizer.ts'

export const salesPermissions: SecurityPermissionDecl[] = [
  // Quotations
  {
    code: 'sales.quotation.read',
    name: 'Satış Tekliflerini Görüntüleme',
    category: 'Satış Teklif',
    description: 'Satış tekliflerini görüntüleyebilir.',
  },
  {
    code: 'sales.quotation.create',
    name: 'Yeni Satış Teklifi Açma',
    category: 'Satış Teklif',
    description: 'Yeni satış teklifi oluşturabilir.',
  },
  {
    code: 'sales.quotation.write',
    name: 'Satış Teklifi Düzenleme',
    category: 'Satış Teklif',
    description: 'Satış teklifi kalemlerini ve koşullarını güncelleyebilir.',
  },
  {
    code: 'sales.quotation.delete',
    name: 'Satış Teklifi Silme',
    category: 'Satış Teklif',
    description: 'Taslak teklifleri silebilir.',
  },
  {
    code: 'sales.quotation.send',
    name: 'Satış Teklifi Gönderme (Business Action)',
    category: 'Satış Teklif',
    description: 'Teklifi müşteriye iletildi durumuna getirebilir.',
  },
  {
    code: 'sales.quotation.accept',
    name: 'Satış Teklifi Kabul Etme / Siparişe Dönüştürme',
    category: 'Satış Teklif',
    description: 'Müşteri tarafından kabul edilen teklifi satış siparişine dönüştürür.',
  },

  // Sales Orders
  {
    code: 'sales.order.read',
    name: 'Satış Siparişlerini Görüntüleme',
    category: 'Satış Siparişi',
    description: 'Satış siparişi listesini ve detaylarını görüntüleyebilir.',
  },
  {
    code: 'sales.order.create',
    name: 'Yeni Satış Siparişi Açma',
    category: 'Satış Siparişi',
    description: 'Yeni satış siparişi oluşturabilir.',
  },
  {
    code: 'sales.order.write',
    name: 'Satış Siparişi Düzenleme',
    category: 'Satış Siparişi',
    description: 'Taslak satış siparişi detaylarını güncelleyebilir.',
  },
  {
    code: 'sales.order.delete',
    name: 'Satış Siparişi Silme',
    category: 'Satış Siparişi',
    description: 'Taslak durumundaki satış siparişlerini silebilir.',
  },
  {
    code: 'sales.order.confirm',
    name: 'Satış Siparişi Onaylama (Commercial Freeze)',
    category: 'Satış Siparişi',
    description: 'Siparişi onaylar, ticari snapshot dondurur ve Outbox event üretir.',
  },
  {
    code: 'sales.order.lock',
    name: 'Satış Siparişi Kilitleme (Operational Hard Lock)',
    category: 'Satış Siparişi',
    description: 'Siparişi operasyonel olarak kapatıp kilitler.',
  },
  {
    code: 'sales.order.cancel',
    name: 'Satış Siparişi İptal Etme',
    category: 'Satış Siparişi',
    description: 'Satış siparişini iptal edebilir.',
  },
  {
    code: 'sales.order.cancel_confirmed',
    name: 'Onaylı Satış Siparişini İptal Etme (Managerial Permission)',
    category: 'Satış Siparişi',
    description: 'Onaylanmış satış siparişini iptal edip rezervasyonları düşürebilir.',
  },
]

export default salesPermissions
