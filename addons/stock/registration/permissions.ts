import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı stock, "İzinler". Yeniden sipariş kuralı kendi kayıt izinlerini taşır. */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('stock.workspace.read', { label: 'Stok yönetimi çalışma alanını görüntüle' })
  permissions.define('stock.move.read', { label: 'Stok durumunu, hareketleri, depo ve lokasyonları görüntüle' })
  permissions.define('stock.transfer.read', { label: 'Mal kabul, sevkiyat ve transferleri görüntüle' })
  permissions.define('stock.transfer.create', { label: 'Transfer emri ve iade belgesi aç' })
  permissions.define('stock.transfer.update', { label: 'Taslak transfer emrini düzenle' })
  permissions.define('stock.transfer.confirm', { label: 'Transfer emrini onayla' })
  permissions.define('stock.transfer.validate', { label: 'Transfer emrini doğrula (stok hareketi oluşturur)' })
  permissions.define('stock.transfer.cancel', { label: 'Transfer emrini iptal et' })
  permissions.define('stock.order.request', { label: 'Satış ve satın alma belgesinden sevk/kabul emri ve rezervasyon iste' })
  permissions.define('stock.production.post', { label: 'İş emrinden malzeme çıkışı ve mamul girişi yap (malzeme maliyetini kullanır)' })
  permissions.define('stock.quarantine.post', { label: 'Malı karantinaya al, karantinadan serbest bırak ya da hurdaya ayır' })
  permissions.define('stock.valuation.read', { label: 'Stok maliyetini ve değerlemeyi görüntüle' })
  permissions.define('stock.valuation.close', { label: 'Maliyet kapanışı yap (ay sonu stok değerini kaydet)' })
  permissions.define('stock.warehouse.manage', { label: 'Depo ve lokasyon tanımla' })
  permissions.define('stock.settings.manage', { label: 'Stok ayarlarını değiştir' })
  permissions.define('stock.count.read', { label: 'Sayımları görüntüle' })
  permissions.define('stock.count.create', { label: 'Sayım aç ve sayım girişi yap' })
  permissions.define('stock.count.validate', { label: 'Sayımı doğrula (fark hareketleri oluşturur)' })
  permissions.define('stock.adjustment.read', { label: 'Fire ve düzeltme fişlerini görüntüle' })
  permissions.define('stock.adjustment.create', { label: 'Fire ve düzeltme fişi aç, onaya gönder' })
  permissions.define('stock.adjustment.approve', { label: 'Fire ve düzeltme fişini onayla, yolda kaybolan malı kayıp yaz (stoktan düşer)' })
  permissions.define('stock.reorder-rule.read', { label: 'Yeniden sipariş kuralları kayıtlarını görüntüle' })
  permissions.define('stock.reorder-rule.create', { label: 'Yeni yeniden sipariş kuralı kaydı aç' })
  permissions.define('stock.reorder-rule.update', { label: 'Yeniden sipariş kuralı kaydını düzenle' })
  permissions.define('stock.reorder-rule.delete', { label: 'Yeniden sipariş kuralı kaydını sil' })
  permissions.define('stock.reorder-rule.export', { label: 'Yeniden sipariş kuralları kayıtlarını dışa aktar (CSV)' })
  // atlas:permissions
}
