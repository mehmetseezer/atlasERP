/** Ekran etiketleri. */
type Badge = { text: string; variant: string }

export const KIND: Record<string, string> = { efatura: 'e-Fatura', earsiv: 'e-Arşiv fatura', eirsaliye: 'e-İrsaliye' }
export const PROFILE: Record<string, string> = {
  TEMELFATURA: 'Temel fatura',
  TICARIFATURA: 'Ticari fatura',
  EARSIVFATURA: 'e-Arşiv',
  TEMELIRSALIYE: 'Temel irsaliye',
}
export const INVOICE_TYPE: Record<string, string> = {
  SATIS: 'Satış',
  IADE: 'İade',
  TEVKIFAT: 'Tevkifat',
  ISTISNA: 'İstisna',
  OZELMATRAH: 'Özel matrah',
  IHRACKAYITLI: 'İhraç kayıtlı',
  SEVK: 'Sevk',
  MATBUDAN: 'Matbudan',
}
export const DOCUMENT_STATUS: Record<string, Badge> = {
  queued: { text: 'Kuyrukta', variant: 'info' },
  sending: { text: 'Gönderiliyor', variant: 'info' },
  sent: { text: 'Gönderildi', variant: 'info' },
  delivered: { text: 'Alıcıya ulaştı', variant: 'success' },
  accepted: { text: 'Kabul edildi', variant: 'success' },
  rejected: { text: 'Reddedildi', variant: 'danger' },
  failed: { text: 'Gönderilemedi', variant: 'danger' },
  error: { text: 'Hatalı', variant: 'danger' },
  cancel_requested: { text: 'İptal ediliyor', variant: 'warning' },
  cancelled: { text: 'İptal', variant: 'neutral' },
}
export const INBOX_STATUS: Record<string, Badge> = {
  new: { text: 'Yeni', variant: 'info' },
  converted: { text: 'Dönüştürüldü', variant: 'success' },
  ignored: { text: 'Yok sayıldı', variant: 'neutral' },
}
export const DELIVERY: Record<string, string> = { electronic: 'Elektronik', paper: 'Kâğıt' }
export const toOptions = (map: Record<string, string>) => Object.entries(map).map(([value, label]) => ({ value, label }))
