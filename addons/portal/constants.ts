/**
 * 🌐 B2B Portal (Müşteri Portalı) Zengin Domain Tanımları & SSOT
 */

// ── 1. Portal Menü Navigasyon Öğeleri (SSOT) ───────────────────────────────────
export const PORTAL_NAV_ITEMS = [
  { id: 'dashboard', label: 'Genel Bakış', route: '/portal', icon: 'ti ti-home' },
  {
    id: 'orders',
    label: 'Siparişlerim & Teklifler',
    route: '/portal/orders',
    icon: 'ti ti-shopping-cart',
  },
  {
    id: 'invoices',
    label: 'Faturalarım & Hesap',
    route: '/portal/invoices',
    icon: 'ti ti-file-dollar',
  },
  { id: 'tickets', label: 'Destek Taleplerim', route: '/portal/tickets', icon: 'ti ti-headset' },
] as const

export type PortalNavId = (typeof PORTAL_NAV_ITEMS)[number]['id']

// ── 2. Portal Sipariş / Teklif Durum Tanımları (Sales Order Portal Mapping) ─────
export const PORTAL_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Teklif / Onay Bekliyor',
    badgeColor: 'amber',
    icon: 'ti ti-clock',
    isSignable: true,
  },
  sent: {
    code: 'sent',
    label: 'Teklif Gönderildi',
    badgeColor: 'sky',
    icon: 'ti ti-mail-forward',
    isSignable: true,
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Sipariş)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isSignable: false,
  },
  done: {
    code: 'done',
    label: 'Teslim Edildi',
    badgeColor: 'slate',
    icon: 'ti ti-truck-delivery',
    isSignable: false,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
    isSignable: false,
  },
} as const

export type PortalOrderStatus = keyof typeof PORTAL_ORDER_STATUS_DEFINITIONS

export function getPortalOrderStatusMeta(status: unknown) {
  if (typeof status === 'string' && status in PORTAL_ORDER_STATUS_DEFINITIONS) {
    return PORTAL_ORDER_STATUS_DEFINITIONS[status as PortalOrderStatus]
  }
  return PORTAL_ORDER_STATUS_DEFINITIONS.draft
}

// ── 3. Portal Fatura Ödeme Durum Tanımları (Invoice State Mapping) ──────────────
export const PORTAL_INVOICE_PAYMENT_STATUS_MAP = {
  not_paid: {
    code: 'not_paid',
    label: 'Ödenmedi',
    badgeColor: 'rose',
    icon: 'ti ti-alert-circle',
  },
  partial: {
    code: 'partial',
    label: 'Kısmi Ödeme',
    badgeColor: 'amber',
    icon: 'ti ti-coin',
  },
  paid: {
    code: 'paid',
    label: 'Ödendi',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
} as const

export type PortalInvoicePaymentStatus = keyof typeof PORTAL_INVOICE_PAYMENT_STATUS_MAP

export function getPortalInvoicePaymentStatusMeta(state: unknown) {
  if (typeof state === 'string' && state in PORTAL_INVOICE_PAYMENT_STATUS_MAP) {
    return PORTAL_INVOICE_PAYMENT_STATUS_MAP[state as PortalInvoicePaymentStatus]
  }
  return PORTAL_INVOICE_PAYMENT_STATUS_MAP.not_paid
}

// ── 4. Portal Destek Bileti Aşama Eşleştirmeleri (Helpdesk Stage Mapping) ────────
export const PORTAL_TICKET_STAGE_MAP = {
  new: { code: 'new', label: 'İletildi', badgeColor: 'sky', icon: 'ti ti-sparkles' },
  in_progress: {
    code: 'in_progress',
    label: 'İnceleniyor',
    badgeColor: 'amber',
    icon: 'ti ti-loader',
  },
  waiting: {
    code: 'waiting',
    label: 'Yanıtınız Bekleniyor',
    badgeColor: 'indigo',
    icon: 'ti ti-clock-pause',
  },
  resolved: {
    code: 'resolved',
    label: 'Çözümlendi',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  closed: { code: 'closed', label: 'Kapatıldı', badgeColor: 'slate', icon: 'ti ti-archive' },
} as const

export type PortalTicketStage = keyof typeof PORTAL_TICKET_STAGE_MAP

export function getPortalTicketStageMeta(stage: unknown) {
  if (typeof stage === 'string' && stage in PORTAL_TICKET_STAGE_MAP) {
    return PORTAL_TICKET_STAGE_MAP[stage as PortalTicketStage]
  }
  return PORTAL_TICKET_STAGE_MAP.new
}

// ── 5. Varsayılan Portal Konfigürasyonu (SSOT) ──────────────────────────────────
export const DEFAULT_PORTAL_CONFIG = {
  sessionKey: 'portal_contact_id',
  allowOnlineSign: true,
  autoConfirmStockReservation: true,
  defaultCurrency: 'TRY',
  ticketDefaultPriority: 'medium' as const,
} as const
