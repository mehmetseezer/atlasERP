import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı sales, "İzinler" (birinci dilim). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('sales.quotation.read', { label: 'Satış tekliflerini görüntüle' })
  permissions.define('sales.quotation.create', { label: 'Yeni satış teklifi aç' })
  permissions.define('sales.quotation.update', { label: 'Satış teklifini düzenle, kaybedildi olarak kapat' })
  permissions.define('sales.quotation.delete', { label: 'Taslak satış teklifini sil' })
  permissions.define('sales.quotation.send', { label: 'Satış teklifini müşteriye gönder' })
  permissions.define('sales.quotation.confirm', { label: 'Teklifi kazanıldı işaretle, siparişe çevir' })
  permissions.define('sales.order.read', { label: 'Satış siparişlerini görüntüle' })
  permissions.define('sales.order.read-all', {
    label: 'Tüm teklif ve siparişleri görüntüle (yoksa yalnızca kendi kayıtları)',
  })
  permissions.define('sales.order.create', { label: 'Yeni satış siparişi aç' })
  permissions.define('sales.order.update', { label: 'Taslak satış siparişini düzenle' })
  permissions.define('sales.order.delete', { label: 'Taslak veya iptal edilmiş siparişi sil' })
  permissions.define('sales.order.confirm', { label: 'Satış siparişini onayla' })
  permissions.define('sales.order.cancel', { label: 'Satış siparişini iptal et' })
  permissions.define('sales.order.close', { label: 'Satış siparişini kapat' })
  permissions.define('sales.order.export', { label: 'Satış siparişlerini dışa aktar (CSV)' })
  permissions.define('sales.order.release-hold', { label: 'Kredi blokesini kaldır' })
  permissions.define('sales.order.record-fulfilment', { label: 'Sevk ve fatura miktarlarını kaydet (entegrasyon)' })
  permissions.define('sales.return.read', { label: 'Satış iadelerini görüntüle' })
  permissions.define('sales.return.create', { label: 'Satış iadesi aç ve düzenle' })
  permissions.define('sales.return.confirm', { label: 'Satış iadesini onayla' })
  permissions.define('sales.report.read', { label: 'Satış raporlarını görüntüle' })
  permissions.define('sales.order.override-price', { label: 'Liste fiyatının altına birim fiyatla in' })
  permissions.define('sales.discount-agreement.manage', { label: 'Müşteri ticari ayarlarını yönet' })
  permissions.define('sales.settings.manage', { label: 'Satış ayarlarını ve kayıp nedenlerini yönet' })
  // atlas:permissions
}
