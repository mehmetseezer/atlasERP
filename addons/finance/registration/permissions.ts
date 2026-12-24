import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı finance, "İzinler" (birinci dilim: fatura, satıcı faturası, cari hareket). */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('finance.workspace.read', { label: 'Finans çalışma alanını görüntüle' })
  permissions.define('finance.invoice.read', { label: 'Satış faturalarını görüntüle' })
  permissions.define('finance.invoice.create', { label: 'Satış faturası taslağı aç' })
  permissions.define('finance.invoice.update', { label: 'Taslak satış faturasını düzenle' })
  permissions.define('finance.invoice.delete', { label: 'Taslak satış faturasını sil' })
  permissions.define('finance.invoice.post', { label: 'Satış faturasını kesinleştir' })
  permissions.define('finance.invoice.cancel', { label: 'Kesinleşmiş satış faturasını iptal et' })
  permissions.define('finance.invoice.export', { label: 'Satış faturalarını dışa aktar (CSV)' })
  permissions.define('finance.invoice.record', { label: 'Onay sonuçlarını faturaya işle (entegrasyon)' })
  permissions.define('finance.vendor-bill.read', { label: 'Alış faturalarını görüntüle ve dışa aktar' })
  permissions.define('finance.vendor-bill.create', { label: 'Alış faturası taslağı aç, düzenle ve sil' })
  permissions.define('finance.vendor-bill.post', { label: 'Alış faturasını kesinleştir' })
  permissions.define('finance.vendor-bill.cancel', { label: 'Kesinleşmiş alış faturasını iptal et' })
  permissions.define('finance.ledger.read', { label: 'Cari bakiye, ekstre ve risk kullanımını görüntüle' })
  // atlas:permissions
}
