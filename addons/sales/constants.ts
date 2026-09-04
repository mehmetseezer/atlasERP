/**
 * 💼 Satış Siparişleri & Teklif Yönetimi Zengin Domain Tanımları & SSOT
 */

export const SALES_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Teklif / Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file-pencil',
    isTerminal: false,
    canConfirm: true,
    canCancel: true,
  },
  sent: {
    code: 'sent',
    label: 'Teklif Gönderildi',
    badgeColor: 'sky',
    icon: 'ti ti-send',
    isTerminal: false,
    canConfirm: true,
    canCancel: true,
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Sipariş)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isTerminal: false,
    canConfirm: false,
    canCancel: true,
  },
  done: {
    code: 'done',
    label: 'Tamamlandı (Teslim)',
    badgeColor: 'teal',
    icon: 'ti ti-package',
    isTerminal: true,
    canConfirm: false,
    canCancel: false,
  },
  risk_hold: {
    code: 'risk_hold',
    label: 'Risk Blokajı (Kredi Limiti Aşıldı)',
    badgeColor: 'amber',
    icon: 'ti ti-alert-triangle',
    isTerminal: false,
    canConfirm: true,
    canCancel: true,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
    isTerminal: true,
    canConfirm: false,
    canCancel: false,
  },
} as const

export type SalesOrderStatus = keyof typeof SALES_ORDER_STATUS_DEFINITIONS
export const SALES_ORDER_STATUS_KEYS = Object.keys(
  SALES_ORDER_STATUS_DEFINITIONS
) as readonly SalesOrderStatus[]

export const SALES_INVOICING_POLICY_DEFINITIONS = {
  ordered: {
    code: 'ordered',
    label: 'Sipariş Edilen Miktar Üzerinden',
  },
  delivered: {
    code: 'delivered',
    label: 'Teslim Edilen Miktar Üzerinden',
  },
} as const

export type SalesInvoicingPolicy = keyof typeof SALES_INVOICING_POLICY_DEFINITIONS
export const SALES_INVOICING_POLICY_KEYS = Object.keys(
  SALES_INVOICING_POLICY_DEFINITIONS
) as readonly SalesInvoicingPolicy[]

export const DEFAULT_SALES_CONFIG = {
  orderPrefix: 'SO',
  defaultPaymentTerms: 30, // 30 gün vade
  quotationExpiryDays: 14, // 14 gün geçerlilik
  autoConfirmStockMove: true,
  defaultTaxRate: 20,
  invoicingPolicy: 'ordered' as SalesInvoicingPolicy,
  quotationTemplateNotes: 'Bu teklif düzenlendiği tarihten itibaren 14 gün süreyle geçerlidir.',
} as const

export function isSalesOrderStatus(val: unknown): val is SalesOrderStatus {
  return typeof val === 'string' && val in SALES_ORDER_STATUS_DEFINITIONS
}

export function isSalesInvoicingPolicy(val: unknown): val is SalesInvoicingPolicy {
  return typeof val === 'string' && val in SALES_INVOICING_POLICY_DEFINITIONS
}

export function getSalesOrderStatusMeta(status: unknown) {
  if (isSalesOrderStatus(status)) {
    return SALES_ORDER_STATUS_DEFINITIONS[status]
  }
  return SALES_ORDER_STATUS_DEFINITIONS.draft
}

export function getSalesInvoicingPolicyMeta(policy: unknown) {
  if (isSalesInvoicingPolicy(policy)) {
    return SALES_INVOICING_POLICY_DEFINITIONS[policy]
  }
  return SALES_INVOICING_POLICY_DEFINITIONS.ordered
}

export const SUBSCRIPTION_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file-pencil',
  },
  active: {
    code: 'active',
    label: 'Aktif Sözleşme',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  paused: {
    code: 'paused',
    label: 'Askıya Alındı',
    badgeColor: 'amber',
    icon: 'ti ti-player-pause',
  },
  closed: {
    code: 'closed',
    label: 'Sonlandırıldı',
    badgeColor: 'rose',
    icon: 'ti ti-circle-x',
  },
} as const

export type SubscriptionStatusKey = keyof typeof SUBSCRIPTION_STATUS_DEFINITIONS

