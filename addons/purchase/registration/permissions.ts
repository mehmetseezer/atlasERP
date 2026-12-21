import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı 15.9 "İzinler" (sipariş, tedarikçi fiyatı ve ayarlar). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('purchase.workspace.read', { label: 'Satın alma çalışma alanını görüntüle' })
  permissions.define('purchase.order.read', { label: 'Satın alma siparişlerini görüntüle' })
  permissions.define('purchase.order.read-all', {
    label: 'Tüm satın alma siparişlerini görüntüle (yoksa yalnızca kendi siparişleri)',
  })
  permissions.define('purchase.order.create', { label: 'Yeni satın alma siparişi aç' })
  permissions.define('purchase.order.update', { label: 'Taslak satın alma siparişini düzenle' })
  permissions.define('purchase.order.delete', { label: 'Taslak veya iptal edilmiş satın alma siparişini sil' })
  permissions.define('purchase.order.confirm', { label: 'Satın alma siparişini onayla' })
  permissions.define('purchase.order.cancel', { label: 'Satın alma siparişini iptal et' })
  permissions.define('purchase.order.close', { label: 'Satın alma siparişini kapat' })
  permissions.define('purchase.order.export', { label: 'Satın alma siparişlerini dışa aktar (CSV)' })
  permissions.define('purchase.order.record', { label: 'Onay, kabul ve fatura sonuçlarını işle (entegrasyon)' })
  permissions.define('purchase.order.receive', { label: 'Mal kabulünü elle işle (stok modülü kurulu değilken)' })
  permissions.define('purchase.return.read', { label: 'Satın alma iadelerini görüntüle' })
  permissions.define('purchase.return.create', { label: 'Satın alma iadesi aç, onayla ve iptal et' })
  permissions.define('purchase.supplier-price.read', { label: 'Tedarikçi fiyatlarını görüntüle' })
  permissions.define('purchase.supplier-price.manage', { label: 'Tedarikçi fiyatlarını yönet' })
  permissions.define('purchase.settings.manage', { label: 'Satın alma parametrelerini ve toleranslarını yönet' })
  // atlas:permissions
}
