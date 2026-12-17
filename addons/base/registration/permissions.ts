import type { PermissionRegistry } from '@atlas/sdk'

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('base.company.read', { label: 'Şirketleri görüntüle' })
  permissions.define('base.company.manage', {
    label: 'Şirket oluştur ve düzenle',
  })
  permissions.define('base.user.read', { label: 'Kullanıcıları görüntüle' })
  permissions.define('base.user.manage', {
    label: 'Kullanıcı oluştur, düzenle, rol ve parola ata',
  })
  permissions.define('base.role.read', { label: 'Rolleri görüntüle' })
  permissions.define('base.role.manage', {
    label: 'Rol oluştur ve izinlerini düzenle',
  })
  permissions.define('base.master-data.read', { label: 'Genel ana veri ekranlarını görüntüle' })
  permissions.define('base.master-data.manage', {
    label: 'Vergi dairesi, banka ve ölçü birimi tanımla',
  })
}
