/** Ekran etiketleri. */
type Badge = { text: string; variant: string }

export const PERIOD_STATUS: Record<string, Badge> = {
  open: { text: 'Açık', variant: 'success' },
  soft_locked: { text: 'Yumuşak kilitli', variant: 'warning' },
  locked: { text: 'Kilitli', variant: 'danger' },
}
export const YEAR_STATUS: Record<string, Badge> = {
  open: { text: 'Açık', variant: 'success' },
  closing: { text: 'Kapanıyor', variant: 'warning' },
  closed: { text: 'Kapalı', variant: 'neutral' },
}
export const ENTRY_STATUS: Record<string, Badge> = {
  draft: { text: 'Taslak', variant: 'neutral' },
  posted: { text: 'Kesinleşmiş', variant: 'success' },
  reversed: { text: 'Ters kaydedildi', variant: 'warning' },
}
export const ENTRY_TYPE: Record<string, string> = {
  general: 'Mahsup',
  receipt: 'Tahsil',
  payment: 'Tediye',
  opening: 'Açılış',
  adjustment: 'Düzeltme',
  closing: 'Kapanış',
}
export const ACCOUNT_TYPE: Record<string, string> = {
  asset: 'Varlık',
  liability: 'Yabancı kaynak',
  equity: 'Öz kaynak',
  income: 'Gelir',
  expense: 'Gider',
  cost: 'Maliyet',
  memo: 'Nazım',
}
export const DOCUMENT_TYPE: Record<string, string> = {
  invoice: 'Fatura',
  receipt: 'Makbuz',
  check: 'Çek',
  voucher: 'Senet',
  shipment: 'İrsaliye',
  other: 'Diğer',
}
export const POSTING_STATUS: Record<string, Badge> = {
  failed: { text: 'Eşlenemedi', variant: 'danger' },
  skipped: { text: 'Kapsam dışı', variant: 'neutral' },
  posted: { text: 'Fişi oluştu', variant: 'success' },
}
export const EVENT_TYPE: Record<string, string> = {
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
}
export const COST_SET: Record<string, string> = { '7A': '7/A', '7B': '7/B' }
export const COST_CENTER_TYPE: Record<string, string> = {
  production: 'Üretim',
  service: 'Hizmet',
  admin: 'Yönetim',
  sales: 'Satış ve pazarlama',
}
export const VAT_OFFSET_STATUS: Record<string, Badge> = {
  done: { text: 'Mahsup edildi', variant: 'success' },
  pending: { text: 'Bekliyor', variant: 'warning' },
  empty: { text: 'KDV yok', variant: 'neutral' },
}
export const PENDING_APPROVAL: Badge = { text: 'Onayda', variant: 'warning' }
export const toOptions = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }))
