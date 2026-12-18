import type { PermissionRegistry } from '@atlas/sdk'

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('contacts.partner.read', { label: 'Carileri görüntüle' })
  permissions.define('contacts.partner.create', { label: 'Yeni cari aç' })
  permissions.define('contacts.partner.update', {
    label: 'Cari kartını, adreslerini, iletişim kişilerini ve banka hesaplarını düzenle',
  })
  permissions.define('contacts.settings.manage', { label: 'Cari gruplarını ve cari ayarlarını yönet' })
}
