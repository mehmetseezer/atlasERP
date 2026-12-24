/** Uygulama katmanının bağımlılıkları ve erişim tanımları. */
import type { InvoiceType } from '../domain/invoice.ts'
import type { Approvals, Modules, Partners, Products, References } from './ports/catalog.ts'
import type { FinanceTables } from './tables.ts'

export interface FinanceDeps {
  readonly t: FinanceTables
  readonly partners: Partners
  /** Yalnızca `modules.has('product')` iken çağrılır */
  readonly products: Products
  readonly refs: References
  readonly approvals: Approvals
  readonly modules: Modules
}

export const LOCAL_CURRENCY = 'TRY'
export const DATE = /^\d{4}-\d{2}-\d{2}$/
export const today = (ctx: { now(): Date }) => ctx.now().toISOString().slice(0, 10)

export const INVOICE_RESOURCE = 'finance.invoice'
/** Onay motorunda belge türleri. */
export const APPROVAL_INVOICE = 'finance.invoice'
export const APPROVAL_VENDOR_BILL = 'finance.vendor-bill'
/** Yalnızca sistem (onay olayı tüketicisi). */
export const RECORD = { permission: 'finance.invoice.record' } as const
export const LEDGER_READ = { permission: 'finance.ledger.read' } as const

/** Fatura türüne göre numara serisi (iş kuralı 1). */
export const SEQUENCES: Record<InvoiceType, { code: string; pattern: string; reset: 'yearly'; label: string }> = {
  sale: { code: 'finance.sale-invoice', pattern: 'SF-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Satış faturası' },
  purchase: { code: 'finance.purchase-invoice', pattern: 'AF-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Alış faturası' },
  sale_return: {
    code: 'finance.sale-return-invoice',
    pattern: 'SIF-{YYYY}-{SEQ:6}',
    reset: 'yearly',
    label: 'Satış iade faturası',
  },
  purchase_return: {
    code: 'finance.purchase-return-invoice',
    pattern: 'AIF-{YYYY}-{SEQ:6}',
    reset: 'yearly',
    label: 'Alış iade faturası',
  },
}
