import type { PermissionRegistry } from '@atlas/sdk'

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('contacts.partner.read', { label: 'Carileri görüntüle' })
  permissions.define('contacts.partner.read-all', {
    label: 'Tüm carileri görüntüle',
    description: 'Yoksa kullanıcı yalnızca temsilcisi olduğu ve temsilcisi atanmamış carileri görür.',
  })
  permissions.define('contacts.partner.create', { label: 'Yeni cari aç' })
  permissions.define('contacts.partner.update', {
    label: 'Cari kartını, adreslerini, iletişim kişilerini ve banka hesaplarını düzenle',
  })
  permissions.define('contacts.partner.delete', { label: 'Belgesi olmayan cari kartını sil' })
  permissions.define('contacts.partner.risk', { label: 'Kredi limitini ve risk durumunu değiştir' })
  permissions.define('contacts.partner.export', { label: 'Carileri dışa aktar' })
  permissions.define('contacts.partner.import', { label: 'Carileri içe aktar' })
  permissions.define('contacts.partner.merge', { label: 'Mükerrer carileri birleştir' })
  permissions.define('contacts.partner.anonymize', { label: 'Gerçek kişi carisini anonimleştir (KVKK)' })
  permissions.define('contacts.settings.manage', { label: 'Cari gruplarını ve cari ayarlarını yönet' })
  // atlas:permissions
}
