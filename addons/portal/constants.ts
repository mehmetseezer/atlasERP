/**
 * 🌐 B2B Portal (Müşteri Portalı) Zengin Domain Tanımları & SSOT
 */

export const PORTAL_NAV_ITEMS = [
  { id: 'dashboard', label: 'Genel Bakış', route: '/portal', icon: 'ti ti-home' },
  { id: 'orders', label: 'Siparişlerim & Teklifler', route: '/portal/orders', icon: 'ti ti-shopping-cart' },
  { id: 'invoices', label: 'Faturalarım & Hesap', route: '/portal/invoices', icon: 'ti ti-file-dollar' },
  { id: 'tickets', label: 'Destek Taleplerim', route: '/portal/tickets', icon: 'ti ti-headset' },
] as const

export const PORTAL_TICKET_STAGE_MAP = {
  new: { label: 'İletildi', badgeColor: 'sky' },
  in_progress: { label: 'İnceleniyor', badgeColor: 'amber' },
  waiting: { label: 'Yanıtınız Bekleniyor', badgeColor: 'indigo' },
  resolved: { label: 'Çözümlendi', badgeColor: 'emerald' },
  closed: { label: 'Kapatıldı', badgeColor: 'slate' },
} as const
