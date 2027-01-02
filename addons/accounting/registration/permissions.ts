import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı accounting, "İzinler" (hesap planı, fiş ve dönem). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('accounting.workspace.read', { label: 'Muhasebe çalışma alanını ve dönemleri görüntüle' })
  permissions.define('accounting.account.read', { label: 'Hesap planını ve masraf merkezlerini görüntüle' })
  permissions.define('accounting.account.manage', { label: 'Hesap ve masraf merkezi aç, düzenle ve sil' })
  permissions.define('accounting.entry.read', { label: 'Yevmiye fişlerini görüntüle' })
  permissions.define('accounting.entry.create', { label: 'Taslak fiş aç, düzenle ve sil' })
  permissions.define('accounting.entry.post', { label: 'Fişi kesinleştir' })
  permissions.define('accounting.entry.reverse', { label: 'Kesinleşmiş fişi ters kaydet' })
  permissions.define('accounting.period.lock', { label: 'Dönemi kilitle ve yumuşak kilitli döneme kayıt yap' })
  permissions.define('accounting.period.reopen', { label: 'Kilitli dönemi yeniden aç' })
  permissions.define('accounting.year.close', { label: 'Mali yılı kapat ve kapanışı geri al' })
  permissions.define('accounting.settings.manage', { label: 'Mali yıl aç, maliyet hesapları seçeneğini ve muhasebe parametrelerini belirle' })
  permissions.define('accounting.entry.record', { label: 'Kaynak modül olayından fiş üret (yalnızca sistem)' })
  permissions.define('accounting.mapping.manage', { label: 'Hesap belirleme kuralları ve eşlenemeyen olaylar' })
  permissions.define('accounting.report.read', { label: 'Defterleri, mizanı, bilançoyu ve gelir tablosunu görüntüle' })
  permissions.define('accounting.vat.manage', { label: 'Vergi takvimini, KDV mahsubunu ve beyanname hazırlığını görüntüle, kaydet ve geri al' })
  // atlas:permissions
}
