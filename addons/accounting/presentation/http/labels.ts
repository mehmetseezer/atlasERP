/** Ekran etiketleri. */
import { translated } from '@atlas/kernel'
type Badge = { text: string; variant: string }

export const PERIOD_STATUS: Record<string, Badge> = translated({
  open: { text: 'Açık', variant: 'success' },
  soft_locked: { text: 'Yumuşak kilitli', variant: 'warning' },
  locked: { text: 'Kilitli', variant: 'danger' },
})
export const YEAR_STATUS: Record<string, Badge> = translated({
  open: { text: 'Açık', variant: 'success' },
  closing: { text: 'Kapanıyor', variant: 'warning' },
  closed: { text: 'Kapalı', variant: 'neutral' },
})
export const ENTRY_STATUS: Record<string, Badge> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  posted: { text: 'Kesinleşmiş', variant: 'success' },
  reversed: { text: 'Ters kaydedildi', variant: 'warning' },
})
export const ENTRY_TYPE: Record<string, string> = translated({
  general: 'Mahsup',
  receipt: 'Tahsil',
  payment: 'Tediye',
  opening: 'Açılış',
  adjustment: 'Düzeltme',
  closing: 'Kapanış',
})
export const ACCOUNT_TYPE: Record<string, string> = translated({
  asset: 'Varlık',
  liability: 'Yabancı kaynak',
  equity: 'Öz kaynak',
  income: 'Gelir',
  expense: 'Gider',
  cost: 'Maliyet',
  memo: 'Nazım',
})
export const DOCUMENT_TYPE: Record<string, string> = translated({
  invoice: 'Fatura',
  receipt: 'Makbuz',
  check: 'Çek',
  voucher: 'Senet',
  shipment: 'İrsaliye',
  other: 'Diğer',
})
export const POSTING_STATUS: Record<string, Badge> = translated({
  failed: { text: 'Eşlenemedi', variant: 'danger' },
  skipped: { text: 'Kapsam dışı', variant: 'neutral' },
  posted: { text: 'Fişi oluştu', variant: 'success' },
})
export const EVENT_TYPE: Record<string, string> = translated({
  'finance.invoice-posted.v1': 'Fatura kesinleşti',
  'finance.invoice-cancelled.v1': 'Fatura iptal edildi',
  'finance.payment-posted.v1': 'Tahsilat/ödeme kesinleşti',
  'finance.payment-cancelled.v1': 'Tahsilat/ödeme iptal edildi',
  'finance.cash-entry-posted.v1': 'Kasa/banka fişi kesinleşti',
  'finance.cash-entry-cancelled.v1': 'Kasa/banka fişi iptal edildi',
  'finance.bank-transfer-posted.v1': 'Virman kesinleşti',
  'finance.bank-transfer-cancelled.v1': 'Virman iptal edildi',
  'finance.instrument-slip-posted.v1': 'Çek/senet bordrosu kesinleşti',
  'finance.instrument-slip-cancelled.v1': 'Çek/senet bordrosu iptal edildi',
  'finance.fx-difference-posted.v1': 'Kur farkı kaydedildi',
  'finance.fx-difference-cancelled.v1': 'Kur farkı iptal edildi',
  'finance.fx-revaluation-posted.v1': 'Kur değerlemesi kaydedildi',
  'finance.fx-revaluation-cancelled.v1': 'Kur değerlemesi iptal edildi',
  'payroll.payroll-posted.v1': 'Ücret bordrosu kesinleşti',
  'payroll.payroll-reversed.v1': 'Ücret bordrosu geri alındı',
  'payroll.termination-calculated.v1': 'Çıkış hesabı kesinleşti',
  'payroll.termination-reversed.v1': 'Çıkış hesabı geri alındı',
  'payroll.severance-provision-posted.v1': 'Kıdem karşılığı ayrıldı',
  'payroll.severance-provision-reversed.v1': 'Kıdem karşılığı geri alındı',
  'stock.valuation-posted.v1': 'Stok değeri değişti',
  'assets.depreciation-posted.v1': 'Amortisman kesinleşti',
  'assets.disposed.v1': 'Sabit kıymet elden çıkarıldı',
  'assets.revalued.v1': 'Sabit kıymet yeniden değerlendi',
  'hr.expense-approved.v1': 'Personel masrafı onaylandı',
  'hr.expense-cancelled.v1': 'Personel masrafı iptal edildi',
})
export const COST_SET: Record<string, string> = { '7A': '7/A', '7B': '7/B' }
export const COST_CENTER_TYPE: Record<string, string> = translated({
  production: 'Üretim',
  service: 'Hizmet',
  admin: 'Yönetim',
  sales: 'Satış ve pazarlama',
})
export const VAT_OFFSET_STATUS: Record<string, Badge> = translated({
  done: { text: 'Mahsup edildi', variant: 'success' },
  pending: { text: 'Bekliyor', variant: 'warning' },
  empty: { text: 'KDV yok', variant: 'neutral' },
})
export const VAT_RETURN_STATUS: Record<string, Badge> = translated({
  none: { text: 'Başlanmadı', variant: 'neutral' },
  draft: { text: 'Taslak', variant: 'warning' },
  final: { text: 'Kesinleşti', variant: 'success' },
})
export const RECURRING_STATUS: Record<string, Badge> = translated({
  active: { text: 'Sürüyor', variant: 'warning' },
  done: { text: 'Tamamlandı', variant: 'success' },
  stopped: { text: 'Durduruldu', variant: 'neutral' },
})
export const RECURRING_KIND: Record<string, string> = translated({ expense: 'Gider dağıtımı', income: 'Gelir dağıtımı' })
export const PENDING_APPROVAL: Badge = translated({ text: 'Onayda', variant: 'warning' })
export const toOptions = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }))
