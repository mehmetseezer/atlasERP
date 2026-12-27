/** Uygulama katmanının bağımlılıkları, kaynak adları ve ortak girdi okuyucuları. */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type InputIssue } from '@atlas/sdk'
import type { Invoices, Receivers, References } from './ports/sources.ts'
import type { Bills, Catalog, InboxPartners, InboxReferences, StockDocuments } from './ports/targets.ts'
import type { ValidateXml } from './ports/validator.ts'
import type { EDocumentTables } from './tables.ts'

export interface EDocumentDeps {
  readonly t: EDocumentTables
  readonly invoices: Invoices
  readonly receivers: Receivers
  readonly refs: References
  readonly validateXml: ValidateXml
  readonly inboxPartners: InboxPartners
  readonly inboxRefs: InboxReferences
  readonly bills: Bills
  readonly stock: StockDocuments
  readonly catalog: Catalog
}

export type Ctx = Omit<HandlerContext, 'publish'>
export type Ref = { id: string; version: number }

export const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/
export const today = (ctx: { now(): Date }) => localDate(ctx.now())

export const DOCUMENT_RESOURCE = 'edocument.document'
export const SERIES_RESOURCE = 'edocument.series'
export const SETTINGS_RESOURCE = 'edocument.settings'
export const PROVIDER_RESOURCE = 'edocument.provider'
export const TAXPAYER_RESOURCE = 'edocument.taxpayer'
export const INBOX_RESOURCE = 'edocument.inbox'
export const INVOICE_RESPONSE_DAYS_PARAMETER = 'edocument.invoice-response-days'
export const DESPATCH_RESPONSE_DAYS_PARAMETER = 'edocument.despatch-response-days'
export const CANCEL_DAYS_PARAMETER = 'edocument.earsiv-cancel-days'

/** Yalnızca sistem: olay tüketicileri ve arka plan işleri */
export const RECORD = { permission: 'edocument.document.record' } as const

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
export const readVkn = (r: InputReader): { vkn: string } => ({
  vkn: r.text('vkn', { required: true, pattern: /^\d{10,11}$/, patternMessage: __('VKN (10 hane) ya da TCKN (11 hane)') }) ?? '',
})
export function failOn(issues: readonly InputIssue[]): void {
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), [...issues])
}
