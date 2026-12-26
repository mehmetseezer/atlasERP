import type { PermissionRegistry } from '@atlas/sdk'

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('product.product.read', { label: 'Ürünleri görüntüle' })
  permissions.define('product.product.create', { label: 'Yeni ürün aç' })
  permissions.define('product.product.update', {
    label: 'Ürün kartını, varyantları, birim çevrimlerini ve barkodları düzenle',
  })
  permissions.define('product.product.delete', { label: 'Hareket görmemiş ürünü sil' })
  permissions.define('product.product.export', { label: 'Ürünleri dışa aktar' })
  permissions.define('product.product.import', { label: 'Ürünleri içe aktar' })
  permissions.define('product.pricelist.read', { label: 'Fiyat listelerini görüntüle' })
  permissions.define('product.pricelist.manage', { label: 'Fiyat listelerini yönet' })
  permissions.define('product.cost.read', { label: 'Ürün maliyetini görüntüle' })
  permissions.define('product.settings.manage', { label: 'Kategorileri, markaları, özellikleri ve ürün ayarlarını yönet' })
  // atlas:permissions
}
