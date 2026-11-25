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
export const INVOICE_STATUS_KEYS = Object.keys(
  INVOICE_STATUS_DEFINITIONS
) as readonly InvoiceStatus[]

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
export const PAYMENT_METHOD_KEYS = Object.keys(
  PAYMENT_METHOD_DEFINITIONS
) as readonly PaymentMethod[]

export function isPaymentMethod(val: unknown): val is PaymentMethod {
  return typeof val === 'string' && val in PAYMENT_METHOD_DEFINITIONS
}

export function getPaymentMethodMeta(method: unknown) {
  if (isPaymentMethod(method)) {
    return PAYMENT_METHOD_DEFINITIONS[method]
  }
  return PAYMENT_METHOD_DEFINITIONS.bank_transfer
}

/**
 * 📚 Yevmiye Fişi Türleri SSOT
 */
export const JOURNAL_TYPE_DEFINITIONS = {
  general: { code: 'general', label: 'Genel Mahsup Fişi', prefix: 'YEV', icon: 'ti ti-book' },
  sale: { code: 'sale', label: 'Satış Yevmiyesi', prefix: 'SYEV', icon: 'ti ti-file-arrow-right' },
  purchase: {
    code: 'purchase',
    label: 'Alış Yevmiyesi',
    prefix: 'AYEV',
    icon: 'ti ti-file-arrow-left',
  },
  bank: { code: 'bank', label: 'Banka Yevmiyesi', prefix: 'BYEV', icon: 'ti ti-building-bank' },
  cash: { code: 'cash', label: 'Kasa Yevmiyesi', prefix: 'KYEV', icon: 'ti ti-cash' },
} as const

export type JournalType = keyof typeof JOURNAL_TYPE_DEFINITIONS

export function isJournalType(val: unknown): val is JournalType {
  return typeof val === 'string' && val in JOURNAL_TYPE_DEFINITIONS
}

/**
 * 🗂️ Hesap Planı Türleri SSOT (Tekdüzen Hesap Planı Kırılımı)
 */
export const ACCOUNT_TYPE_DEFINITIONS = {
  asset: {
    code: 'asset',
    label: 'Dönen / Duran Varlıklar (Aktif)',
    group: '1-2',
    balanceType: 'debit',
  },
  liability: {
    code: 'liability',
    label: 'Kısa / Uzun Vadeli Yabancı Kaynaklar (Pasif)',
    group: '3-4',
    balanceType: 'credit',
  },
  equity: { code: 'equity', label: 'Özkaynaklar', group: '5', balanceType: 'credit' },
  income: {
    code: 'income',
    label: 'Gelir Tablosu Hesapları (Gelir)',
    group: '6',
    balanceType: 'credit',
  },
  expense: {
    code: 'expense',
    label: 'Gider Hesapları / Maliyet',
    group: '7',
    balanceType: 'debit',
  },
} as const

export type AccountType = keyof typeof ACCOUNT_TYPE_DEFINITIONS

export function isAccountType(val: unknown): val is AccountType {
  return typeof val === 'string' && val in ACCOUNT_TYPE_DEFINITIONS
}

/**
 * 📑 DMS Belge Durumları SSOT
 */
export const DMS_DOCUMENT_STATUS_DEFINITIONS = {
  draft: { code: 'draft', label: 'Taslak / Yüklendi', badgeColor: 'slate' },
  extracted: { code: 'extracted', label: 'OCR Okundu', badgeColor: 'indigo' },
  converted_to_bill: {
    code: 'converted_to_bill',
    label: 'Faturaya Dönüştü',
    badgeColor: 'emerald',
  },
} as const

export type DmsDocumentStatus = keyof typeof DMS_DOCUMENT_STATUS_DEFINITIONS

export function isDmsDocumentStatus(val: unknown): val is DmsDocumentStatus {
  return typeof val === 'string' && val in DMS_DOCUMENT_STATUS_DEFINITIONS
}

/**
 * ⚙️ Faturalama & Muhasebe Ayarları SSOT
 */
export interface InvoicingConfig {
  defaultTaxRate: number
  paymentTermsDays: number
  autoPostInvoices: boolean
  withholdingRate: number
  lockDate: string
  fiscalYearStart: string
}

export const DEFAULT_INVOICING_CONFIG: InvoicingConfig = {
  defaultTaxRate: 20,
  paymentTermsDays: 14,
  autoPostInvoices: true,
  withholdingRate: 0,
  lockDate: '2025-12-31',
  fiscalYearStart: '01-01',
} as const

/**
 * 🏛️ Türkiye Tekdüzen Hesap Planı (THP) Varsayılan Çekirdek Hesaplar SSOT
 */
export const DEFAULT_CHART_OF_ACCOUNTS: Array<{
  code: string
  name: string
  type: AccountType
  reconcile: boolean
}> = [
  { code: '100', name: 'Kasa Hesabı (Nakit TL)', type: 'asset', reconcile: true },
  { code: '102', name: 'Bankalar Hesabı (Vadesiz TL)', type: 'asset', reconcile: true },
  {
    code: '108',
    name: 'Diğer Hazır Değerler (POS Kart Alacakları)',
    type: 'asset',
    reconcile: true,
  },
  { code: '120', name: 'Alıcılar (Müşteri Ticari Alacakları)', type: 'asset', reconcile: true },
  { code: '150', name: 'İlk Madde ve Malzeme Deposu', type: 'asset', reconcile: true },
  { code: '153', name: 'Ticari Mallar Depo Envanteri', type: 'asset', reconcile: true },
  { code: '191', name: 'İndirilecek KDV Hesabı (%20)', type: 'asset', reconcile: true },
  {
    code: '320',
    name: 'Satıcılar (Tedarikçi Ticari Borçları)',
    type: 'liability',
    reconcile: true,
  },
  { code: '335', name: 'Personele Borçlar (Maaş & Masraf)', type: 'liability', reconcile: true },
  {
    code: '360',
    name: 'Ödenecek Vergi ve Fonlar (Stopaj/Damga)',
    type: 'liability',
    reconcile: true,
  },
  {
    code: '361',
    name: 'Ödenecek Sosyal Güvenlik Kesintileri (SGK)',
    type: 'liability',
    reconcile: true,
  },
  { code: '391', name: 'Hesaplanan KDV Hesabı (%20)', type: 'liability', reconcile: true },
  { code: '500', name: 'Ödenmiş Kuruluş Sermayesi', type: 'equity', reconcile: false },
  { code: '600', name: 'Yurtiçi Satışlar Hasılatı', type: 'income', reconcile: false },
  { code: '601', name: 'Yurtdışı Satışlar Hasılatı', type: 'income', reconcile: false },
  { code: '621', name: 'Satılan Ticari Mallar Maliyeti (STMM)', type: 'expense', reconcile: false },
  { code: '646', name: 'Kambiyo Kârları (Döviz Gelirleri)', type: 'income', reconcile: false },
  { code: '656', name: 'Kambiyo Zararları (Döviz Giderleri)', type: 'expense', reconcile: false },
  {
    code: '679',
    name: 'Diğer Olağandışı Gelir ve Kârlar (Kasa Fazlası)',
    type: 'income',
    reconcile: false,
  },
  {
    code: '689',
    name: 'Diğer Olağandışı Gider ve Zararlar (Kasa Noksanı)',
    type: 'expense',
    reconcile: false,
  },
  { code: '770', name: 'Genel Yönetim & İşletme Giderleri', type: 'expense', reconcile: false },
] as const
