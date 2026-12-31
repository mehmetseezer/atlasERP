/** Ödeme talepleri (ADR-0030): kaynak modül açar ve iptal eder, finans tek fişle toplu öder. */
import { ConflictError, Money, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CancelPaymentRequest,
  CreatePaymentRequest,
  ListPaymentRequests,
  PayPaymentRequests,
  PaymentRequestStatusOptions,
  type CashEntryDto,
  type CashEntryInput,
  type PaymentRequestDto,
  type PaymentRequestInput,
  type PaymentRequestSource,
  type PaymentRequestStatus,
} from '../contracts/index.ts'
import type { FinanceDeps } from './deps.ts'
import { readDate, readId, validator, type Ref } from './documents.ts'
import type { PaymentRequestRow } from './rows.ts'

const RESOURCE = 'finance.payment-request'
const CREATE = { permission: `${RESOURCE}.create` } as const
const CURRENCY = 'TRY'
/** Bir fişle ödenecek en çok talep */
const PAY_MAX = 1000

const toRequest = (r: PaymentRequestRow): PaymentRequestDto => ({
  id: r.id,
  sourceType: r.source_type,
  sourceId: r.source_id,
  sourceNo: r.source_no,
  payeeName: r.payee_name,
  currencyCode: r.currency_code,
  amount: r.amount,
  dueDate: r.due_date,
  description: r.description,
  status: r.status,
  cashEntryId: r.cash_entry_id,
})

const readSource = validator<PaymentRequestSource>((r) => ({
  sourceType: r.text('sourceType', { required: true, max: 100 }) ?? '',
  sourceId: r.text('sourceId', { required: true, pattern: ID }) ?? '',
}))

export function paymentRequestQueryHandlers({ t }: FinanceDeps) {
  const list: QueryHandlerRegistration<{ status: PaymentRequestStatus }, PaymentRequestDto[]> = {
    query: ListPaymentRequests,
    access: { permission: `${RESOURCE}.read` },
    validate: validator((r) => {
      const status = r.text('status', { required: true }) as PaymentRequestStatus
      if (!PaymentRequestStatusOptions.some((o) => o.value === status)) r.issues.push({ path: 'status', message: __('geçersiz') })
      return { status }
    }),
    handle: async ({ status }) =>
      (await t.paymentRequests.find({ status }, { orderBy: [['due_date', status === 'open' ? 'asc' : 'desc'], ['payee_name', 'asc']], limit: PAY_MAX })).map(toRequest),
  }
  return [list]
}

/** Fiş komutları: talep, elle açılan çıkış fişiyle aynı kurallardan geçer. */
export interface EntryCommands {
  readonly create: CommandHandlerRegistration<CashEntryInput, CashEntryDto>
  readonly post: CommandHandlerRegistration<Ref, CashEntryDto>
}

export function paymentRequestCommandHandlers({ t }: FinanceDeps, entries: EntryCommands) {
  const create: CommandHandlerRegistration<PaymentRequestInput, PaymentRequestDto> = {
    command: CreatePaymentRequest,
    access: CREATE,
    validate(input) {
      const value = validator((r) => ({
        sourceType: r.text('sourceType', { required: true, max: 100 }) ?? '',
        sourceId: r.text('sourceId', { required: true, pattern: ID }) ?? '',
        sourceNo: r.text('sourceNo', { required: true, max: 60 }) ?? '',
        payeeName: r.text('payeeName', { required: true, max: 200 }) ?? '',
        amount: r.text('amount', { required: true, pattern: /^\d{1,13}(\.\d{1,2})?$/, patternMessage: __('en çok 2 ondalıklı tutar') }) ?? '',
        dueDate: readDate(r, 'dueDate') ?? '',
        description: r.text('description', { max: 500 }) ?? '',
      }))(input)
      const issues = [...(value.dueDate ? [] : [{ path: 'dueDate', message: __('zorunlu') }]), ...(Money.parse(value.amount, CURRENCY).isZero() ? [{ path: 'amount', message: __('sıfırdan büyük olmalı') }] : [])]
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const values = {
        source_no: input.sourceNo,
        payee_name: input.payeeName,
        currency_code: CURRENCY,
        amount: Money.parse(input.amount, CURRENCY).toDecimalString(),
        due_date: input.dueDate,
        description: input.description ?? '',
        status: 'open' as const,
        cash_entry_id: null,
        updated_at: now,
      }
      const existing = await t.paymentRequests.lockForUpdate({ source_type: input.sourceType, source_id: input.sourceId })
      if (existing && existing.status !== 'cancelled') return toRequest(existing)
      const row: PaymentRequestRow = existing
        ? { ...existing, ...values, version: await t.paymentRequests.updateVersioned({ id: existing.id }, existing.version, values) }
        : { id: ctx.newId(), company_id: ctx.companyId!, source_type: input.sourceType, source_id: input.sourceId, ...values, version: 1, created_at: now }
      if (!existing) await t.paymentRequests.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toRequest(row)
    },
  }
  const cancel: CommandHandlerRegistration<PaymentRequestSource, boolean> = {
    command: CancelPaymentRequest,
    access: CREATE,
    validate: readSource,
    async handle(input, ctx) {
      const row = await t.paymentRequests.lockForUpdate({ source_type: input.sourceType, source_id: input.sourceId })
      if (!row || row.status === 'cancelled') return false
      if (row.status === 'paid') throw new ConflictError(__('{payee_name} ödemesi yapılmış; geri almak için önce finansta ödeme fişini iptal edin.', { payee_name: row.payee_name }))
      await t.paymentRequests.updateVersioned({ id: row.id }, row.version, { status: 'cancelled', updated_at: ctx.now().toISOString() })
      ctx.audit.resource(RESOURCE, row.id, { status: { before: 'open', after: 'cancelled' } })
      return true
    },
  }
  const pay: CommandHandlerRegistration<{ readonly ids: readonly string[]; readonly cashboxId?: string; readonly bankAccountId?: string; readonly date?: string }, { cashEntryId: string; paid: number }> = {
    command: PayPaymentRequests,
    access: { permission: `${RESOURCE}.pay` },
    validate: validator((r) => {
      const ids = [...new Set(r.list('ids', { pattern: ID, max: PAY_MAX }))]
      if (!ids.length) r.issues.push({ path: 'ids', message: __('en az bir talep seçin') })
      const [cashboxId, bankAccountId, date] = [readId(r, 'cashboxId'), readId(r, 'bankAccountId'), readDate(r, 'date')]
      return { ids, ...(cashboxId ? { cashboxId } : {}), ...(bankAccountId ? { bankAccountId } : {}), ...(date ? { date } : {}) }
    }),
    async handle({ ids, ...account }, ctx) {
      const rows: PaymentRequestRow[] = []
      for (const id of ids) {
        const row = await t.paymentRequests.lockForUpdate({ id })
        if (!row) throw new NotFoundError(__('Ödeme talebi bulunamadı.'))
        if (row.status !== 'open') throw new ConflictError(__('{payee_name}: talep artık açık değil; listeyi yenileyin.', { payee_name: row.payee_name }))
        rows.push(row)
      }
      const total = rows.reduce((sum, r) => sum.add(Money.parse(r.amount, CURRENCY)), Money.zero(CURRENCY))
      const numbers = [...new Set(rows.map((r) => r.source_no))].join(', ')
      const entry = await entries.create.handle({ ...account, type: 'out', amount: total.toDecimalString(), description: sourceText('Ödeme talepleri ({count}): {numbers}', { count: rows.length, numbers }).slice(0, 500) }, ctx)
      if (entry.currencyCode !== CURRENCY) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'account', message: __('TL hesabı seçin') }])
      // Bağ kesinleştirmeden önce yazılır: olay, fişin hangi modülün taleplerini ödediğini taşır.
      for (const row of rows) await t.paymentRequests.updateVersioned({ id: row.id }, row.version, { status: 'paid', cash_entry_id: entry.id, updated_at: ctx.now().toISOString() })
      await entries.post.handle({ id: entry.id, version: entry.version }, ctx)
      return { cashEntryId: entry.id, paid: rows.length }
    },
  }
  return [create, cancel, pay]
}
