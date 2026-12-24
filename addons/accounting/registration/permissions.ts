import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı accounting, "İzinler" (hesap planı, fiş ve dönem). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('accounting.workspace.read', { label: 'Muhasebe çalışma alanını ve dönemleri görüntüle' })
  permissions.define('accounting.account.read', { label: 'Hesap planını görüntüle' })
  permissions.define('accounting.account.manage', { label: 'Hesap aç, düzenle ve sil' })
  permissions.define('accounting.entry.read', { label: 'Yevmiye fişlerini görüntüle' })
  permissions.define('accounting.entry.create', { label: 'Taslak fiş aç, düzenle ve sil' })
  permissions.define('accounting.entry.post', { label: 'Fişi kesinleştir' })
  permissions.define('accounting.entry.reverse', { label: 'Kesinleşmiş fişi ters kaydet' })
  permissions.define('accounting.period.lock', { label: 'Dönemi kilitle ve yumuşak kilitli döneme kayıt yap' })
  permissions.define('accounting.period.reopen', { label: 'Kilitli dönemi yeniden aç' })
  permissions.define('accounting.settings.manage', { label: 'Mali yıl aç ve maliyet hesapları seçeneğini belirle' })
  permissions.define('accounting.entry.record', { label: 'Kaynak modül olayından fiş üret (yalnızca sistem)' })
  permissions.define('accounting.mapping.manage', { label: 'Hesap belirleme kuralları ve eşlenemeyen olaylar' })
  // atlas:permissions
}
