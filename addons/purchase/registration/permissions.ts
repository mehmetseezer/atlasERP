import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı 15.9 "İzinler" (talep, sipariş, iade, tedarikçi fiyatı ve ayarlar). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('purchase.workspace.read', { label: 'Satın alma çalışma alanını görüntüle' })
  permissions.define('purchase.requisition.read', { label: 'Satın alma taleplerini görüntüle' })
  permissions.define('purchase.requisition.read-all', {
    label: 'Tüm satın alma taleplerini görüntüle (yoksa yalnızca kendi talepleri)',
  })
  permissions.define('purchase.requisition.create', { label: 'Satın alma talebi aç' })
  permissions.define('purchase.requisition.update', { label: 'Taslak satın alma talebini düzenle, iptal et ve sil' })
  permissions.define('purchase.requisition.submit', { label: 'Satın alma talebini onaya gönder' })
  permissions.define('purchase.requisition.approve', {
    label: 'Onay kuralına takılmayan satın alma taleplerini onayla veya reddet',
  })
  permissions.define('purchase.rfq.read', { label: 'Teklif isteklerini ve karşılaştırmayı görüntüle' })
  permissions.define('purchase.rfq.create', { label: 'Teklif isteği aç, gönder ve tedarikçi teklifi gir' })
  permissions.define('purchase.rfq.write-message', { label: 'Teklif isteğini tedarikçilere e-postayla gönder' })
  permissions.define('purchase.rfq.award', { label: 'Teklif isteğinde kazananı seç (taslak sipariş açılır)' })
  permissions.define('purchase.agreement.read', { label: 'Çerçeve sözleşmeleri görüntüle' })
  permissions.define('purchase.agreement.manage', { label: 'Çerçeve sözleşme aç, etkinleştir, iptal et ve sil' })
  permissions.define('purchase.order.read', { label: 'Satın alma siparişlerini görüntüle' })
  permissions.define('purchase.order.read-all', {
    label: 'Tüm satın alma siparişlerini görüntüle (yoksa yalnızca kendi siparişleri)',
  })
  permissions.define('purchase.order.create', { label: 'Yeni satın alma siparişi aç' })
  permissions.define('purchase.order.update', {
    label: 'Taslak satın alma siparişini düzenle; onaylı siparişin iletildiğini ve tedarikçi teyidini işle',
  })
  permissions.define('purchase.order.delete', { label: 'Taslak veya iptal edilmiş satın alma siparişini sil' })
  permissions.define('purchase.order.confirm', { label: 'Satın alma siparişini onayla' })
  permissions.define('purchase.order.cancel', { label: 'Satın alma siparişini iptal et' })
  permissions.define('purchase.order.close', { label: 'Satın alma siparişini kapat' })
  permissions.define('purchase.order.export', { label: 'Satın alma siparişlerini dışa aktar (CSV)' })
  permissions.define('purchase.order.write-message', { label: 'Satın alma siparişini tedarikçiye e-postayla gönder' })
  permissions.define('purchase.order.record', { label: 'Onay, kabul ve fatura sonuçlarını işle (entegrasyon)' })
  permissions.define('purchase.order.receive', { label: 'Mal kabulünü elle işle (stok modülü kurulu değilken)' })
  permissions.define('purchase.return.read', { label: 'Satın alma iadelerini görüntüle' })
  permissions.define('purchase.return.create', { label: 'Satın alma iadesi aç, onayla ve iptal et' })
  permissions.define('purchase.import.read', { label: 'İthalat dosyalarını görüntüle' })
  permissions.define('purchase.import.manage', { label: 'İthalat dosyası aç, düzenle ve sil' })
  permissions.define('purchase.import.allocate', { label: 'İthalat masrafını stok maliyetine dağıt ve geri al' })
  permissions.define('purchase.match.resolve', { label: 'Eşleştirme farklarını kabul et veya reddet' })
  permissions.define('purchase.report.read', { label: 'Satın alma raporlarını görüntüle' })
  permissions.define('purchase.supplier-score.read', {
    label: 'Tedarikçi değerlendirmesini görüntüle (zamanında teslim, iade, kalite, fiyat sapması)',
  })
  permissions.define('purchase.supplier-price.read', { label: 'Tedarikçi fiyatlarını görüntüle' })
  permissions.define('purchase.supplier-price.manage', { label: 'Tedarikçi fiyatlarını yönet' })
  permissions.define('purchase.settings.manage', { label: 'Satın alma parametrelerini ve toleranslarını yönet' })
  // atlas:permissions
}
