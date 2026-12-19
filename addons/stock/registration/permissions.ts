import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı stock, "İzinler"; sonraki dilimler transfer, sayım ve değerleme izinlerini ekler. */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('stock.workspace.read', { label: 'Stok yönetimi çalışma alanını görüntüle' })
  permissions.define('stock.move.read', { label: 'Stok durumunu, hareketleri, depo ve lokasyonları görüntüle' })
  permissions.define('stock.warehouse.manage', { label: 'Depo ve lokasyon tanımla' })
  permissions.define('stock.settings.manage', { label: 'Stok ayarlarını değiştir' })
  // atlas:permissions
}
