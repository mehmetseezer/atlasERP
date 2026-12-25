import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı finance, "İzinler" (fatura, satıcı faturası, cari hareket, tahsilat/ödeme, kasa ve banka). */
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
  permissions.define('finance.payment.read', { label: 'Tahsilat ve ödemeleri görüntüle ve dışa aktar' })
  permissions.define('finance.payment.create', { label: 'Tahsilat ve ödeme taslağı aç, düzenle ve sil' })
  permissions.define('finance.payment.post', { label: 'Tahsilat ve ödemeyi kesinleştir, açık kalemleri kapat' })
  permissions.define('finance.payment.cancel', { label: 'Kesinleşmiş tahsilat ve ödemeyi iptal et' })
  permissions.define('finance.cash.read', { label: 'Kasaları ve kasa fişlerini görüntüle' })
  permissions.define('finance.cash.read-all', { label: 'Sorumlusu başkası olan kasaları da gör' })
  permissions.define('finance.cash.manage', { label: 'Kasa tanımla, kasa fişi aç, kesinleştir ve iptal et' })
  permissions.define('finance.bank.read', { label: 'Banka hesaplarını görüntüle' })
  permissions.define('finance.bank.manage', { label: 'Banka hesabı tanımla, banka hareketi ve virman gir' })
  permissions.define('finance.bank-balance.read', { label: 'Banka bakiyesi ve hareketlerini görüntüle' })
  permissions.define('finance.instrument.read', { label: 'Çek, senet ve bordroları görüntüle' })
  permissions.define('finance.instrument.manage', { label: 'Çek/senet bordrosu aç, kesinleştir ve iptal et' })
  permissions.define('finance.report.read', { label: 'KDV dökümü ve Ba/Bs mutabakat listesini görüntüle' })
  permissions.define('finance.settings.manage', { label: 'Finans ayarlarını değiştir' })
  // atlas:permissions
}
