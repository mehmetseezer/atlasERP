/** Ekran etiketleri. */
type Badge = { text: string; variant: string }

export const PERIOD_STATUS: Record<string, Badge> = {
  open: { text: 'Açık', variant: 'success' },
  soft_locked: { text: 'Yumuşak kilitli', variant: 'warning' },
  locked: { text: 'Kilitli', variant: 'danger' },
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
export const COST_SET: Record<string, string> = { '7A': '7/A', '7B': '7/B' }
export const toOptions = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }))
