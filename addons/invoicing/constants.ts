/**
 * 🧾 Invoicing (Finans & Fatura) Zengin Domain Tanımları & SSOT
 */

export const INVOICE_TYPE_DEFINITIONS = {
  out_invoice: {
    code: 'out_invoice',
    label: 'Müşteri Faturası (Satış)',
    prefix: 'INV',
    badgeColor: 'emerald',
    icon: 'ti ti-file-arrow-right',
    direction: 'receivable', // Alacak
  },
  in_invoice: {
    code: 'in_invoice',
    label: 'Tedarikçi Faturası (Alış)',
    prefix: 'BILL',
    badgeColor: 'indigo',
    icon: 'ti ti-file-arrow-left',
    direction: 'payable', // Borç
  },
  out_refund: {
    code: 'out_refund',
    label: 'Müşteri İade Faturası',
    prefix: 'RINV',
    badgeColor: 'rose',
    icon: 'ti ti-receipt-refund',
    direction: 'payable',
  },
  in_refund: {
    code: 'in_refund',
    label: 'Tedarikçi İade Faturası',
    prefix: 'RBILL',
    badgeColor: 'amber',
    icon: 'ti ti-receipt-refund',
    direction: 'receivable',
  },
} as const

export type InvoiceType = keyof typeof INVOICE_TYPE_DEFINITIONS
export const INVOICE_TYPE_KEYS = Object.keys(INVOICE_TYPE_DEFINITIONS) as readonly InvoiceType[]

export function isInvoiceType(val: unknown): val is InvoiceType {
  return typeof val === 'string' && val in INVOICE_TYPE_DEFINITIONS
}

export function getInvoiceTypeMeta(type: unknown) {
  if (isInvoiceType(type)) {
    return INVOICE_TYPE_DEFINITIONS[type]
  }
  return INVOICE_TYPE_DEFINITIONS.out_invoice
}

export const INVOICE_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
  },
  posted: {
    code: 'posted',
    label: 'Onaylandı (Kesildi)',
    badgeColor: 'emerald',
    icon: 'ti ti-check',
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
  },
} as const

export type InvoiceStatus = keyof typeof INVOICE_STATUS_DEFINITIONS
export const INVOICE_STATUS_KEYS = Object.keys(INVOICE_STATUS_DEFINITIONS) as readonly InvoiceStatus[]

export function isInvoiceStatus(val: unknown): val is InvoiceStatus {
  return typeof val === 'string' && val in INVOICE_STATUS_DEFINITIONS
}

export function getInvoiceStatusMeta(status: unknown) {
  if (isInvoiceStatus(status)) {
    return INVOICE_STATUS_DEFINITIONS[status]
  }
  return INVOICE_STATUS_DEFINITIONS.draft
}

export const PAYMENT_STATE_DEFINITIONS = {
  not_paid: {
    code: 'not_paid',
    label: 'Ödenmedi',
    badgeColor: 'rose',
    icon: 'ti ti-clock-exclamation',
  },
  partial: {
    code: 'partial',
    label: 'Kısmi Ödendi',
    badgeColor: 'amber',
    icon: 'ti ti-hourglass-low',
  },
  paid: {
    code: 'paid',
    label: 'Ödendi',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
} as const

export type PaymentState = keyof typeof PAYMENT_STATE_DEFINITIONS
export const PAYMENT_STATE_KEYS = Object.keys(PAYMENT_STATE_DEFINITIONS) as readonly PaymentState[]

export function isPaymentState(val: unknown): val is PaymentState {
  return typeof val === 'string' && val in PAYMENT_STATE_DEFINITIONS
}

export function getPaymentStateMeta(state: unknown) {
  if (isPaymentState(state)) {
    return PAYMENT_STATE_DEFINITIONS[state]
  }
  return PAYMENT_STATE_DEFINITIONS.not_paid
}

export const PAYMENT_METHOD_DEFINITIONS = {
  bank_transfer: {
    code: 'bank_transfer',
    label: 'Banka Havalesi / EFT',
    badgeColor: 'indigo',
    icon: 'ti ti-building-bank',
  },
  credit_card: {
    code: 'credit_card',
    label: 'Kredi / Banka Kartı',
    badgeColor: 'sky',
    icon: 'ti ti-credit-card',
  },
  cash: {
    code: 'cash',
    label: 'Nakit (Kasa)',
    badgeColor: 'emerald',
    icon: 'ti ti-cash',
  },
  check: {
    code: 'check',
    label: 'Çek / Senet',
    badgeColor: 'amber',
    icon: 'ti ti-file-certificate',
  },
} as const

export type PaymentMethod = keyof typeof PAYMENT_METHOD_DEFINITIONS
export const PAYMENT_METHOD_KEYS = Object.keys(PAYMENT_METHOD_DEFINITIONS) as readonly PaymentMethod[]

export function isPaymentMethod(val: unknown): val is PaymentMethod {
  return typeof val === 'string' && val in PAYMENT_METHOD_DEFINITIONS
}

export function getPaymentMethodMeta(method: unknown) {
  if (isPaymentMethod(method)) {
    return PAYMENT_METHOD_DEFINITIONS[method]
  }
  return PAYMENT_METHOD_DEFINITIONS.bank_transfer
}
