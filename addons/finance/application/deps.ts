/** Uygulama katmanının bağımlılıkları ve erişim tanımları. */
import { translated } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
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
export const today = (ctx: { now(): Date }) => localDate(ctx.now())

export const INVOICE_RESOURCE = 'finance.invoice'
/** Onay motorunda belge türleri. */
export const APPROVAL_INVOICE = 'finance.invoice'
export const APPROVAL_VENDOR_BILL = 'finance.vendor-bill'
/** Yalnızca sistem (onay olayı tüketicisi). */
export const RECORD = { permission: 'finance.invoice.record' } as const
export const REPORT_READ = { permission: 'finance.report.read' } as const
export const LEDGER_READ = { permission: 'finance.ledger.read' } as const
/** Satışçı: yalnızca bakiye ve vadesi geçen tutar; ekstre ve kalemler görünmez */
export const BALANCE_READ = { permission: 'finance.balance.read' } as const

/** Fatura türüne göre numara serisi (iş kuralı 1). */
export const SEQUENCES: Record<InvoiceType, { code: string; pattern: string; reset: 'yearly'; label: string }> = translated({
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
  freelance: { code: 'finance.freelance-receipt', pattern: 'SMM-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Serbest meslek makbuzu' },
  expense_slip: { code: 'finance.expense-slip', pattern: 'GP-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Gider pusulası' },
})

export const PAYMENT_RESOURCE = 'finance.payment'
export const CASH_ENTRY_RESOURCE = 'finance.cash-entry'
export const PAYMENT_SEQUENCES = translated({
  in: { code: 'finance.receipt', pattern: 'TH-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Tahsilat' },
  out: { code: 'finance.payment', pattern: 'OD-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Ödeme' },
} as const)
/** Kasa fişi, banka hareketi ve virman aynı seriyi kullanır. */
export const CASH_ENTRY_SEQUENCE = translated({
  code: 'finance.cash-entry',
  pattern: 'KF-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Kasa ve banka fişi',
} as const)

export const INSTRUMENT_RESOURCE = 'finance.instrument'
export const INSTRUMENT_SLIP_RESOURCE = 'finance.instrument-slip'
export const INSTRUMENT_SLIP_SEQUENCE = translated({
  code: 'finance.instrument-slip',
  pattern: 'CS-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Çek/senet bordrosu',
} as const)

export const FX_DIFFERENCE_SEQUENCE = translated({
  code: 'finance.fx-difference',
  pattern: 'KRF-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Kur farkı',
} as const)
export const FX_REVALUATION_SEQUENCE = translated({
  code: 'finance.fx-revaluation',
  pattern: 'KD-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Kur değerlemesi',
} as const)
/** Kur farkı faturasının kaynağı */
export const FX_SOURCE = { module: 'finance', type: 'fx-difference' } as const

export const PAYMENT_RUN_SEQUENCE = translated({
  code: 'finance.payment-run',
  pattern: 'OO-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Ödeme önerisi',
} as const)

export const BALANCE_LETTER_RESOURCE = 'finance.balance-letter'
export const BALANCE_LETTER_SEQUENCE = translated({
  code: 'finance.balance-letter',
  pattern: 'MM-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Mutabakat mektubu',
} as const)

type Caller = Pick<HandlerContext, 'principal' | 'can'>
/** Handler içi ek izin (sistem işlemleri serbest). */
export const allowed = async (ctx: Caller, permission: string) =>
  ctx.principal?.kind === 'system' || (await ctx.can(permission))
