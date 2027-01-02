/**
 * Ödeme önerisi (Modül Kitapçığı finance, "Tahsilat ve ödeme"): vadesi gelen alış faturalarından taslak liste
 * açılır, kullanıcı satır ve tutar seçer; kesinleşince her cariye bir ödeme yazılır. Taslak hiçbir kaydı değiştirmez.
 */
import { ConflictError, DomainError, Money, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreatePaymentRun,
  DeletePaymentRun,
  GetPaymentRun,
  GetPaymentRunFile,
  ListPaymentRuns,
  PostPaymentRun,
  UpdatePaymentRun,
  type PaymentRunDetailDto,
  type PaymentRunDto,
  type PaymentRunFileDto,
} from '../contracts/index.ts'
import { isPurchase } from '../domain/invoice.ts'
import { PAYMENT_RUN_SEQUENCE, today, type FinanceDeps } from './deps.ts'
import { readAmount, readDate, readId, readRef, validator, type Ref } from './documents.ts'
import { partnerNames } from './invoices.ts'
import { paymentCsv, pain001 } from './payment-file.ts'
import { registerPayment } from './payments.ts'
import type { PaymentRunLineRow, PaymentRunRow } from './rows.ts'
import { heldInvoices, invoiceTypes, openItems, type OpenItem } from './settlement.ts'

const READ = { permission: 'finance.payment.read' } as const
const CREATE = { permission: 'finance.payment.create' } as const
const POST = { permission: 'finance.payment.post' } as const
const RESOURCE = 'finance.payment-run'
const MAX_LINES = 1000

const keyOf = (invoiceId: string, installmentId: string | null) => `${invoiceId}|${installmentId ?? ''}`
const total = (lines: readonly PaymentRunLineRow[], currency: string) =>
  lines.filter((l) => l.selected === 1).reduce((s, l) => s.add(Money.parse(l.amount, currency)), Money.zero(currency))

/** Carinin ödenebilir alış belgeleri ve mahsup edilebilecek borç kalemleri (avans, alış iadesi) */
async function payableOf(deps: FinanceDeps, partnerId: string, currency: string) {
  const items = (await openItems(deps, partnerId)).filter((i) => i.entry.currency_code === currency)
  const types = await invoiceTypes(deps, items.map((i) => i.entry))
  const held = await heldInvoices(deps, partnerId)
  const bills = items.filter((i) => i.side === 'credit' && isPurchase(types.get(i.entry.doc_id)) && !held.has(i.entry.doc_id))
  const offsets = items.filter((i) => i.side === 'debit' && (i.entry.doc_type === 'payment' || types.get(i.entry.doc_id) === 'purchase_return'))
  return { bills, offset: offsets.reduce((s, i) => s.add(i.residual), Money.zero(currency)) }
}

function toDto(r: PaymentRunRow, lines: readonly PaymentRunLineRow[], account: string): PaymentRunDto {
  return {
    id: r.id,
    number: r.number,
    date: r.date,
    bankAccountId: r.bank_account_id,
    bankAccountName: account,
    currencyCode: r.currency_code,
    dueUntil: r.due_until,
    status: r.status,
    total: total(lines, r.currency_code).toDecimalString(),
    partnerCount: new Set(lines.filter((l) => l.selected === 1).map((l) => l.partner_id)).size,
    version: r.version,
  }
}

async function load(deps: FinanceDeps, id: string, lock = false): Promise<PaymentRunRow> {
  const r = lock ? await deps.t.paymentRuns.lockForUpdate({ id }) : await deps.t.paymentRuns.findOne({ id })
  if (!r) throw new NotFoundError(__('Ödeme önerisi bulunamadı.'))
  return r
}
async function loadDraft(deps: FinanceDeps, id: string): Promise<PaymentRunRow> {
  const r = await load(deps, id, true)
  if (r.status !== 'draft') throw new ConflictError(__('Ödeme önerisi kesinleşmiş; değiştirilemez.'))
  return r
}
const linesOf = (deps: FinanceDeps, id: string) => deps.t.paymentRunLines.find({ run_id: id }, { orderBy: [['due_date', 'asc'], ['invoice_no', 'asc']] })

/** Carilerin hesap para birimindeki IBAN'ı; önce varsayılan hesap */
async function ibansOf(deps: FinanceDeps, partnerIds: readonly string[], currency: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!partnerIds.length) return out
  const accounts = (await deps.partners.bankAccounts(partnerIds)).filter((a) => a.currencyCode === currency && a.iban)
  for (const a of [...accounts].sort((x, y) => Number(y.isDefault) - Number(x.isDefault)))
    if (!out.has(a.partnerId)) out.set(a.partnerId, a.iban)
  return out
}

async function detail(deps: FinanceDeps, r: PaymentRunRow): Promise<PaymentRunDetailDto> {
  const lines = await linesOf(deps, r.id)
  const ids = [...new Set(lines.map((l) => l.partner_id))]
  const [names, ibans, account] = await Promise.all([
    partnerNames(deps, ids),
    ibansOf(deps, ids, r.currency_code),
    deps.t.bankAccounts.findOne({ id: r.bank_account_id }),
  ])
  const partners = []
  for (const partnerId of ids) {
    const own = lines.filter((l) => l.partner_id === partnerId)
    const { bills, offset } = await payableOf(deps, partnerId, r.currency_code)
    const residual = new Map(bills.map((b) => [keyOf(b.entry.doc_id, b.installmentId), b.residual.toDecimalString()]))
    const paymentId = own.find((l) => l.payment_id)?.payment_id
    const payment = paymentId ? await deps.t.payments.findOne({ id: paymentId }) : undefined
    partners.push({
      partnerId,
      partnerName: names.get(partnerId)?.name ?? '',
      iban: ibans.get(partnerId) ?? '',
      total: total(own, r.currency_code).toDecimalString(),
      offset: offset.toDecimalString(),
      payment: payment ? { id: payment.id, number: payment.number ?? '', status: payment.status } : null,
      lines: own.map((l) => ({
        id: l.id,
        invoiceId: l.invoice_id,
        invoiceNo: l.invoice_no,
        dueDate: l.due_date,
        residual: residual.get(keyOf(l.invoice_id, l.installment_id)) ?? '0.00',
        amount: l.amount,
        selected: l.selected === 1,
      })),
    })
  }
  partners.sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'tr'))
  return { ...toDto(r, lines, account?.name ?? ''), partners }
}

export function paymentRunQueryHandlers(deps: FinanceDeps) {
  const byId = validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' }))
  const list: QueryHandlerRegistration<Record<string, never>, PaymentRunDto[]> = {
    query: ListPaymentRuns,
    access: READ,
    async handle() {
      const [runs, accounts] = await Promise.all([
        deps.t.paymentRuns.find({}, { orderBy: [['date', 'desc'], ['number', 'desc']], limit: 200 }),
        deps.t.bankAccounts.find({}),
      ])
      const names = new Map(accounts.map((a) => [a.id, a.name]))
      return Promise.all(runs.map(async (r) => toDto(r, await linesOf(deps, r.id), names.get(r.bank_account_id) ?? '')))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PaymentRunDetailDto> = {
    query: GetPaymentRun,
    access: READ,
    validate: byId,
    handle: async ({ id }) => detail(deps, await load(deps, id)),
  }
  const file: QueryHandlerRegistration<{ id: string; format: 'pain001' | 'csv' }, PaymentRunFileDto> = {
    query: GetPaymentRunFile,
    access: POST,
    validate: validator((r) => {
      const format = r.text('format', { required: true })
      if (format && format !== 'pain001' && format !== 'csv') r.issues.push({ path: 'format', message: __('pain001 ya da csv') })
      return { id: r.text('id', { required: true, pattern: ID }) ?? '', format: format as 'pain001' | 'csv' }
    }),
    async handle({ id, format }) {
      const run = await load(deps, id)
      if (run.status !== 'posted') throw new ConflictError(__('Talimat dosyası kesinleşmiş öneriden alınır.'))
      const [d, account, company] = await Promise.all([detail(deps, run), deps.t.bankAccounts.findOne({ id: run.bank_account_id }), deps.refs.company()])
      const paid = d.partners.filter((p) => p.payment?.status === 'posted')
      const missing = paid.filter((p) => !p.iban).map((p) => p.partnerName)
      if (missing.length) throw new DomainError(__('Cari kartında {currency_code} IBAN\'ı yok: {missing}.', { currency_code: run.currency_code, missing: missing.join(', ') }))
      if (!paid.length) throw new DomainError(__('Önerinin geçerli ödemesi yok.'))
      if (format === 'pain001' && !account?.iban) throw new DomainError(__('Banka hesabının IBAN bilgisi yok; hesap kartına ekleyin.'))
      const content = {
        number: run.number,
        date: run.date,
        createdAt: run.updated_at,
        currency: run.currency_code,
        debtor: { name: company.name, iban: account?.iban ?? '' },
        payments: paid.map((p) => ({
          number: p.payment!.number,
          name: p.partnerName,
          iban: p.iban,
          amount: p.total,
          description: p.lines.filter((l) => l.selected).map((l) => l.invoiceNo).join(' '),
        })),
      }
      return format === 'csv'
        ? { fileName: `${run.number}.csv`, contentType: 'text/csv; charset=utf-8', content: paymentCsv(content) }
        : { fileName: `${run.number}.xml`, contentType: 'application/xml; charset=utf-8', content: pain001(content) }
    },
  }
  return [list, get, file]
}

export function paymentRunCommandHandlers(deps: FinanceDeps) {
  /** Başka taslak önerideki seçili satırlar ikinci kez önerilmez. */
  async function reserved(): Promise<Set<string>> {
    const out = new Set<string>()
    for (const run of await deps.t.paymentRuns.find({ status: 'draft' }))
      for (const l of await linesOf(deps, run.id)) if (l.selected === 1) out.add(keyOf(l.invoice_id, l.installment_id))
    return out
  }

  const create: CommandHandlerRegistration<{ bankAccountId: string; dueUntil: string; date?: string }, PaymentRunDetailDto> = {
    command: CreatePaymentRun,
    access: CREATE,
    validate: validator((r) => {
      const [bankAccountId, dueUntil, date] = [readId(r, 'bankAccountId'), readDate(r, 'dueUntil'), readDate(r, 'date')]
      if (!bankAccountId) r.issues.push({ path: 'bankAccountId', message: __('zorunlu') })
      if (!dueUntil) r.issues.push({ path: 'dueUntil', message: __('zorunlu') })
      return { bankAccountId: bankAccountId ?? '', dueUntil: dueUntil ?? '', ...(date ? { date } : {}) }
    }),
    async handle(input, ctx) {
      const account = await deps.t.bankAccounts.findOne({ id: input.bankAccountId })
      if (!account || account.is_active !== 1 || account.type !== 'current')
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'bankAccountId', message: __('etkin bir vadesiz hesap seçin') }])
      const taken = await reserved()
      const partners = new Set(
        (await deps.t.invoices.find({ status: 'posted', currency_code: account.currency_code })).filter((i) => isPurchase(i.type) && Number(i.residual) > 0).map((i) => i.partner_id)
      )
      const found: OpenItem[] = []
      for (const id of partners)
        found.push(...(await payableOf(deps, id, account.currency_code)).bills.filter((b) => b.dueDate <= input.dueUntil && !taken.has(keyOf(b.entry.doc_id, b.installmentId))))
      if (!found.length) throw new DomainError(__('Bu tarihe kadar vadesi gelen, ödenmemiş {currency_code} alış faturası yok.', { currency_code: account.currency_code }))
      if (found.length > MAX_LINES) throw new DomainError(__('{count} kalem bulundu; bir öneriye en çok {MAX_LINES} kalem girer. Daha erken bir vade seçin.', { count: found.length, MAX_LINES }))
      const now = ctx.now().toISOString()
      const date = input.date ?? today(ctx)
      const run: PaymentRunRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(PAYMENT_RUN_SEQUENCE.code, { date }),
        date,
        bank_account_id: account.id,
        currency_code: account.currency_code,
        due_until: input.dueUntil,
        status: 'draft',
        created_by: ctx.principal?.userId ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.paymentRuns.insert(run)
      for (const i of found)
        await deps.t.paymentRunLines.insert({
          id: ctx.newId(),
          company_id: run.company_id,
          run_id: run.id,
          partner_id: i.entry.partner_id,
          invoice_id: i.entry.doc_id,
          installment_id: i.installmentId,
          invoice_no: i.docNo,
          due_date: i.dueDate,
          amount: i.residual.toDecimalString(),
          selected: 1,
          payment_id: null,
        })
      ctx.audit.resource(RESOURCE, run.id, { number: { after: run.number } })
      return detail(deps, run)
    },
  }

  type Update = Ref & { date?: string; lines: ReadonlyArray<{ id: string; amount: string }> }
  const update: CommandHandlerRegistration<Update, PaymentRunDetailDto> = {
    command: UpdatePaymentRun,
    access: CREATE,
    validate: validator((r, input): Update => {
      const raw = (input as { lines?: unknown } | null)?.lines
      if (!Array.isArray(raw) || raw.length > MAX_LINES) r.issues.push({ path: 'lines', message: __('liste olmalı') })
      const date = readDate(r, 'date')
      return {
        ...readRef(r),
        ...(date ? { date } : {}),
        lines: (Array.isArray(raw) ? raw : []).map((item) => {
          const l = new InputReader(item)
          const value = { id: l.text('id', { required: true, pattern: ID }) ?? '', amount: readAmount(l, 'amount') }
          r.absorb(`lines.${value.id}`, l)
          return value
        }),
      }
    }),
    async handle(input, ctx) {
      const run = await loadDraft(deps, input.id)
      const lines = await linesOf(deps, run.id)
      const wanted = new Map(input.lines.map((l) => [l.id, l.amount]))
      const issues = []
      const residuals = new Map<string, Money>()
      for (const partnerId of new Set(lines.map((l) => l.partner_id)))
        for (const b of (await payableOf(deps, partnerId, run.currency_code)).bills) residuals.set(keyOf(b.entry.doc_id, b.installmentId), b.residual)
      for (const l of lines) {
        const text = wanted.get(l.id)
        if (text === undefined) {
          await deps.t.paymentRunLines.update({ id: l.id }, { selected: 0 })
          continue
        }
        const amount = Money.parse(text, run.currency_code)
        const residual = residuals.get(keyOf(l.invoice_id, l.installment_id)) ?? Money.zero(run.currency_code)
        if (amount.isZero()) issues.push({ path: `lines.${l.id}.amount`, message: __('sıfırdan büyük olmalı') })
        else if (amount.compare(residual) > 0) issues.push({ path: `lines.${l.id}.amount`, message: __('açık tutar {residual}', { residual: residual.toString() }) })
        else await deps.t.paymentRunLines.update({ id: l.id }, { selected: 1, amount: amount.toDecimalString() })
      }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      await deps.t.paymentRuns.updateVersioned({ id: run.id }, input.version, { ...(input.date ? { date: input.date } : {}), updated_at: ctx.now().toISOString() })
      return detail(deps, await load(deps, run.id))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePaymentRun,
    access: CREATE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }, ctx) {
      const run = await loadDraft(deps, id)
      await deps.t.paymentRunLines.delete({ run_id: id })
      await deps.t.paymentRuns.delete({ id })
      ctx.audit.resource(RESOURCE, id, { number: { before: run.number } })
    },
  }

  const post: CommandHandlerRegistration<Ref, PaymentRunDetailDto> = {
    command: PostPaymentRun,
    access: POST,
    validate: validator(readRef),
    async handle({ id, version }, ctx: HandlerContext) {
      const run = await loadDraft(deps, id)
      const lines = (await linesOf(deps, id)).filter((l) => l.selected === 1)
      if (!lines.length) throw new DomainError(__('Ödenecek satır seçilmemiş.'))
      const ids = [...new Set(lines.map((l) => l.partner_id))]
      const names = await partnerNames(deps, ids)
      for (const partnerId of ids) {
        const own = lines.filter((l) => l.partner_id === partnerId)
        try {
          const payment = await registerPayment(deps, ctx, {
            direction: 'out',
            partnerId,
            date: run.date,
            bankAccountId: run.bank_account_id,
            amount: total(own, run.currency_code).toDecimalString(),
            reference: run.number,
            allocations: own.map((l) => ({ invoiceId: l.invoice_id, ...(l.installment_id ? { installmentId: l.installment_id } : {}), amount: l.amount })),
            source: { module: 'finance', type: 'payment-run', id: run.id },
            idempotencyKey: `payment-run:${run.id}:${partnerId}`,
          })
          for (const l of own) await deps.t.paymentRunLines.update({ id: l.id }, { payment_id: payment.id })
        } catch (error) {
          // Hangi carinin ödemesinin takıldığı görünsün; öneri bütünüyle geri alınır.
          if (error instanceof ValidationError)
            throw new DomainError(__('{name}: {message}. Öneriyi güncelleyin.', { name: names.get(partnerId)?.name ?? __('Cari'), message: error.issues[0]?.message ?? error.message }), { cause: error })
          throw error
        }
      }
      await deps.t.paymentRuns.updateVersioned({ id }, version, { status: 'posted', updated_at: ctx.now().toISOString() })
      ctx.audit.resource(RESOURCE, id, { status: { before: 'draft', after: 'posted' } })
      return detail(deps, await load(deps, id))
    },
  }
  return [create, update, remove, post]
}
