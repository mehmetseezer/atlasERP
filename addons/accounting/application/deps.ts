/** Uygulama katmanının bağımlılıkları, erişim tanımları ve ortak girdi okuyucuları. */
import { ValidationError, __, translated } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type InputIssue } from '@atlas/sdk'
import type { Approvals, Partners, Products, References } from './ports/catalog.ts'
import type { CloseSources } from './ports/close-sources.ts'
import type { VatDocuments } from './ports/vat-documents.ts'
import type { AccountingTables } from './tables.ts'

export interface AccountingDeps {
  readonly t: AccountingTables
  readonly partners: Partners
  readonly refs: References
  readonly products: Products
  readonly approvals: Approvals
  readonly vatDocuments: VatDocuments
  readonly close: CloseSources
}

export type Ctx = Omit<HandlerContext, 'publish'>
export type Ref = { id: string; version: number }

export const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/
export const today = (ctx: { now(): Date }) => localDate(ctx.now())

export const ENTRY_RESOURCE = 'accounting.entry'
export const ACCOUNT_RESOURCE = 'accounting.account'
export const PERIOD_RESOURCE = 'accounting.period'
export const RULE_RESOURCE = 'accounting.mapping-rule'
export const POSTING_RESOURCE = 'accounting.posting-event'
export const FISCAL_YEAR_RESOURCE = 'accounting.fiscal-year'
export const COST_CENTER_RESOURCE = 'accounting.cost-center'
export const SETTINGS_RESOURCE = 'accounting.settings'
export const VAT_RETURN_RESOURCE = 'accounting.vat-return'
export const RECURRING_RESOURCE = 'accounting.recurring-entry'
export const TAX_FILING_RESOURCE = 'accounting.tax-filing'
/** Onay kuralının belge türü */
export const APPROVAL_ENTRY = 'accounting.journal-entry'
export const ENTRY_SEQUENCE = translated({
  code: 'accounting.journal-entry',
  pattern: 'YF-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Yevmiye fişi',
} as const)

/** Okuyucuyu `validate` işlevine çevirir. */
export const validator =
  <T>(read: (r: InputReader, input: unknown) => T) =>
  (input: unknown): T => {
    const r = new InputReader(input)
    const v = read(r, input)
    r.done()
    return v
  }
export const readId = (r: InputReader): { id: string } => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })
export const readRef = (r: InputReader): Ref => ({
  ...readId(r),
  version: r.int('version', { required: true, min: 1 }) ?? 0,
})
export function failOn(issues: readonly InputIssue[]): void {
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), [...issues])
}
