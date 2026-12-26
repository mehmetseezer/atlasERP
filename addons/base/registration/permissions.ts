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
  permissions.define('base.access.manage', { label: 'Kullanıcıların modül yetkilerini düzenle' })
  permissions.define('base.module.manage', { label: 'Modülleri kur, aç ve kapat (bütün şirketleri etkiler)' })
  permissions.define('base.backup.manage', { label: 'Yedekleme saatini belirle ve yedek al (bütün şirketleri kapsar)' })
  permissions.define('base.master-data.read', { label: 'Genel ana veri ekranlarını görüntüle' })
  permissions.define('base.master-data.manage', {
    label: 'Vergi dairesi, banka, ölçü birimi ve ödeme koşulu tanımla',
  })
  permissions.define('base.currency.read', { label: 'Para birimlerini ve döviz kurlarını görüntüle' })
  permissions.define('base.currency.manage', { label: 'Para birimi düzenle, kur gir ve TCMB kurlarını al' })
  permissions.define('base.tax.read', { label: 'Vergi tanımlarını görüntüle' })
  permissions.define('base.tax.manage', { label: 'Vergi tanımla ve oran değiştir' })
  permissions.define('base.sequence.manage', { label: 'Numara serilerinin biçimini değiştir' })
  permissions.define('base.settings.manage', { label: 'Şirket ayarlarını değiştir ve kurulu modülleri görüntüle' })
  permissions.define('base.custom-field.manage', { label: 'Kayıt türlerine özel alan tanımla' })
  permissions.define('base.audit.read', { label: 'Denetim kaydını görüntüle' })
  permissions.define('base.approval-rule.manage', { label: 'Onay kurallarını tanımla' })
  permissions.define('base.approval.read', {
    label: 'Kendi onay taleplerini ve onayını bekleyenleri görüntüle, onay ver',
  })
  permissions.define('base.approval.read-all', { label: 'Bütün onay taleplerini görüntüle' })
  permissions.define('base.delegation.manage', { label: 'Bütün kullanıcıların vekâletlerini yönet' })
}
