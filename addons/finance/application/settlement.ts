/**
 * Kapatma (Modül Kitapçığı finance, iş kuralları 6, 8): borç ve alacak hareketlerinin açık
 * tutarlarını birbirine bağlar, bağları geri alır. Fatura tarafı taksit bazında kapanır; açık tutar
 * üç yerde birlikte güncellenir: cari hareket, belge (fatura ya da tahsilat/ödeme) ve taksit.
 */
import { ConflictError, DomainError, Money, NotFoundError, convertMoney, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetOpenItems,
  ListSettlements,
  ReconcileEntries,
  ReconcilePartner,
  UndoReconciliation,
  type OpenItemDto,
  type SettlementDto,
} from '../contracts/index.ts'
import { fxDifference, isSettling, matchSlices, oldestFirst, type OpenSlice, type SliceMatch } from '../domain/settlement.ts'
import type { InvoiceType } from '../domain/invoice.ts'
import { INVOICE_RESOURCE, LEDGER_READ, LOCAL_CURRENCY, PAYMENT_RESOURCE, type FinanceDeps } from './deps.ts'
import { readAmount, readId, validator } from './documents.ts'
import { postFxDifference, undoFxDifference } from './fx-posting.ts'
import type { InstallmentRow, LedgerRow, ReconciliationRow } from './rows.ts'

type Ctx = HandlerContext
const SETTLE = { permission: 'finance.payment.post' } as const

export interface OpenItem extends OpenSlice {
  readonly side: 'debit' | 'credit'
  readonly entry: LedgerRow
  readonly amount: Money
}

export const isDebit = (e: Pick<LedgerRow, 'debit'>) => Number(e.debit) !== 0

// --- Açık kalemler ------------------------------------------------------------------------------

/** Hareketin açık kalemleri: faturada her açık taksit, diğerlerinde hareketin kendisi. */
function itemsOf(entry: LedgerRow, installments: readonly InstallmentRow[]): OpenItem[] {
  const money = (text: string) => Money.parse(text, entry.currency_code)
  const base = { entryId: entry.id, date: entry.date, docNo: entry.doc_no, entry } as const
  const side = isDebit(entry) ? ('debit' as const) : ('credit' as const)
  const parts =
    entry.doc_type === 'invoice' && installments.length
      ? installments.map((i) => ({ installmentId: i.id, dueDate: i.due_date, amount: i.amount, residual: i.residual }))
      : [{ installmentId: null, dueDate: entry.due_date, amount: entry.amount_currency, residual: entry.residual }]
  return parts
    .map((p) => ({ ...base, ...p, side, amount: money(p.amount), residual: money(p.residual) }))
    .filter((p) => !p.residual.isZero())
}

const entryItems = async (deps: FinanceDeps, entry: LedgerRow) =>
  itemsOf(entry, entry.doc_type === 'invoice' ? await deps.t.installments.find({ invoice_id: entry.doc_id }) : []).sort(
    oldestFirst
  )

/** Carinin açık kalemleri, en eski vade önce. */
export async function openItems(deps: FinanceDeps, partnerId: string): Promise<OpenItem[]> {
  const out: OpenItem[] = []
  for (const entry of await deps.t.ledger.find({ partner_id: partnerId }))
    if (Number(entry.residual) > 0) out.push(...(await entryItems(deps, entry)))
  return out.sort(oldestFirst)
}

export async function toOpenItems(deps: FinanceDeps, items: readonly OpenItem[]): Promise<OpenItemDto[]> {
  const types = await invoiceTypes(
    deps,
    items.map((i) => i.entry)
  )
  return items.map((i) => ({ ...toOpenItem(i), invoiceType: types.get(i.entry.doc_id) ?? null }))
}

/** Hareketlerin fatura türleri (fatura kimliğine göre); az sayıdaysa tek tek, çoksa topluca okunur. */
export async function invoiceTypes(
  deps: FinanceDeps,
  entries: readonly LedgerRow[]
): Promise<ReadonlyMap<string, InvoiceType>> {
  const ids = [...new Set(entries.filter((e) => e.doc_type === 'invoice').map((e) => e.doc_id))]
  const rows =
    ids.length > 20
      ? await deps.t.invoices.find({})
      : await Promise.all(ids.map((id) => deps.t.invoices.findOne({ id })))
  return new Map(rows.flatMap((r) => (r ? [[r.id, r.type] as const] : [])))
}

const toOpenItem = (i: OpenItem): Omit<OpenItemDto, 'invoiceType'> => ({
  entryId: i.entryId,
  installmentId: i.installmentId,
  side: i.side,
  docType: i.entry.doc_type as OpenItemDto['docType'],
  docId: i.entry.doc_id,
  docNo: i.docNo,
  date: i.date,
  dueDate: i.dueDate,
  currencyCode: i.entry.currency_code,
  amount: i.amount.toDecimalString(),
  residual: i.residual.toDecimalString(),
})

// --- Kapatma ve geri alma -----------------------------------------------------------------------

/** Açık tutarı değiştirir (`delta` negatifse kapatır, pozitifse geri açar). */
async function shiftResidual(
  deps: FinanceDeps,
  ctx: Ctx,
  entryId: string,
  installmentId: string | null,
  delta: Money
): Promise<LedgerRow> {
  const entry = await deps.t.ledger.lockForUpdate({ id: entryId })
  if (!entry) throw new NotFoundError(__('Cari hareket bulunamadı.'))
  const next = (residual: string, amount: string) => {
    const value = Money.parse(residual, entry.currency_code).add(delta)
    if (value.isNegative() || value.compare(Money.parse(amount, entry.currency_code)) > 0)
      throw new ConflictError(
        __('{doc_no}: açık tutar bu işlem sırasında değişti; sayfayı yenileyip tekrar deneyin.', { doc_no: entry.doc_no })
      )
    return value.toDecimalString()
  }
  const residual = next(entry.residual, entry.amount_currency)
  const updated_at = ctx.now().toISOString()
  await deps.t.ledger.update({ id: entry.id }, { residual })
  if (entry.doc_type === 'invoice') await deps.t.invoices.update({ id: entry.doc_id }, { residual, updated_at })
  if (entry.doc_type === 'payment') await deps.t.payments.update({ id: entry.doc_id }, { residual, updated_at })
  if (installmentId) {
    const i = await deps.t.installments.lockForUpdate({ id: installmentId })
    if (!i) throw new NotFoundError(__('Vade taksiti bulunamadı.'))
    await deps.t.installments.update({ id: i.id }, { residual: next(i.residual, i.amount) })
  }
  return entry
}

export async function applyMatches(
  deps: FinanceDeps,
  ctx: Ctx,
  matches: readonly SliceMatch[],
  auto: boolean
): Promise<ReconciliationRow[]> {
  const rows: ReconciliationRow[] = []
  for (const m of matches) {
    const debit = await shiftResidual(deps, ctx, m.debit.entryId, m.debit.installmentId, m.amount.negate())
    const credit = await shiftResidual(deps, ctx, m.credit.entryId, m.credit.installmentId, m.amount.negate())
    const row: ReconciliationRow = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      partner_id: debit.partner_id,
      debit_entry_id: debit.id,
      debit_installment_id: m.debit.installmentId,
      credit_entry_id: credit.id,
      credit_installment_id: m.credit.installmentId,
      currency_code: m.amount.currency,
      amount: convertMoney(m.amount, debit.rate, LOCAL_CURRENCY).toDecimalString(),
      amount_currency: m.amount.toDecimalString(),
      fx_diff: fxDifference(m.amount, debit.rate, credit.rate, LOCAL_CURRENCY).toDecimalString(),
      date: debit.date > credit.date ? debit.date : credit.date,
      auto: auto ? 1 : 0,
      created_at: ctx.now().toISOString(),
    }
    await deps.t.reconciliations.insert(row)
    await postFxDifference(deps, ctx, row, debit, credit)
    rows.push(row)
  }
  return rows
}

export async function undoMatch(deps: FinanceDeps, ctx: Ctx, row: ReconciliationRow): Promise<void> {
  const amount = Money.parse(row.amount_currency, row.currency_code)
  await undoFxDifference(deps, ctx, row.id)
  const debit = await shiftResidual(deps, ctx, row.debit_entry_id, row.debit_installment_id, amount)
  const credit = await shiftResidual(deps, ctx, row.credit_entry_id, row.credit_installment_id, amount)
  await deps.t.reconciliations.delete({ id: row.id })
  for (const [entry, other] of [
    [debit, credit],
    [credit, debit],
  ] as const) {
    const resource =
      entry.doc_type === 'invoice' ? INVOICE_RESOURCE : entry.doc_type === 'payment' ? PAYMENT_RESOURCE : undefined
    if (resource)
      await ctx.activity.note(resource, entry.doc_id, sourceText('Kapatma geri alındı: {doc_no}, {amount}.', { doc_no: other.doc_no, amount: amount.toString() }))
  }
}

/** Hareketin bütün kapatmaları (borç ya da alacak tarafında). */
export const matchesOfEntry = async (deps: FinanceDeps, entryId: string) => [
  ...(await deps.t.reconciliations.find({ debit_entry_id: entryId })),
  ...(await deps.t.reconciliations.find({ credit_entry_id: entryId })),
]

export async function toSettlements(deps: FinanceDeps, rows: readonly ReconciliationRow[]): Promise<SettlementDto[]> {
  const entries = new Map<string, LedgerRow>()
  for (const id of new Set(rows.flatMap((r) => [r.debit_entry_id, r.credit_entry_id]))) {
    const e = await deps.t.ledger.findOne({ id })
    if (e) entries.set(id, e)
  }
  const doc = (id: string) => {
    const e = entries.get(id)
    return { docType: e?.doc_type ?? '', docId: e?.doc_id ?? '', docNo: e?.doc_no ?? '' }
  }
  return rows
    .map((r) => ({
      id: r.id,
      date: r.date,
      auto: r.auto === 1,
      currencyCode: r.currency_code,
      amount: r.amount_currency,
      fxDiff: r.fx_diff,
      debit: doc(r.debit_entry_id),
      credit: doc(r.credit_entry_id),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.debit.docNo.localeCompare(b.debit.docNo))
}

/** Belgenin kapatmaları (fatura ve tahsilat/ödeme ekranı). */
export async function settlementsOf(
  deps: FinanceDeps,
  docType: 'invoice' | 'payment',
  docId: string
): Promise<SettlementDto[]> {
  const entry = await deps.t.ledger.findOne({ doc_type: docType, doc_id: docId })
  return entry ? toSettlements(deps, await matchesOfEntry(deps, entry.id)) : []
}

/** Carinin ödemesi durdurulan alış belgeleri (ADR-0081) */
export const heldInvoices = async (deps: FinanceDeps, partnerId: string): Promise<ReadonlySet<string>> =>
  new Set((await deps.t.invoices.select({ where: { partner_id: partnerId, status: 'posted', hold_reason: { notIn: [''] } } })).map((i) => i.id))

/**
 * Tahsilat, ödeme ya da çek/senedin kalanını karşı taraftaki açık kalemlere FIFO ile dağıtır. Diğer
 * tahsilat ve ödemeler otomatik kapanmaz: avansın iadesi ya da mahsup kullanıcının kararıdır.
 */
export async function settleFifo(deps: FinanceDeps, ctx: Ctx, payment: LedgerRow): Promise<ReconciliationRow[]> {
  const own = await entryItems(deps, payment)
  const debit = isDebit(payment)
  const held = await heldInvoices(deps, payment.partner_id)
  const documents = (await openItems(deps, payment.partner_id)).filter(
    (i) =>
      !held.has(i.entry.doc_id) &&
      i.side === (debit ? 'credit' : 'debit') &&
      !isSettling(i.entry.doc_type) &&
      i.entry.currency_code === payment.currency_code
  )
  return applyMatches(deps, ctx, debit ? matchSlices(own, documents) : matchSlices(documents, own), true)
}

/** İade faturasını asıl faturasıyla kapatır; asıl fatura ödenmişse iade açık alacak/borç kalır. */
export async function settleReturn(deps: FinanceDeps, ctx: Ctx, entry: LedgerRow, originalId: string): Promise<void> {
  const original = await deps.t.ledger.findOne({ doc_type: 'invoice', doc_id: originalId })
  if (!original) throw new NotFoundError(__('Asıl faturanın cari hareketi bulunamadı.'))
  await settleAgainst(deps, ctx, entry, [original])
}

/**
 * Aynı kaynak belgeden (ör. mağaza vardiyası) gelen tahsilat ve faturalar birbirini kapatır: kaynak parayı fatura
 * taslakken aktarmış olabilir. Cariye ait başka kalemlere dokunulmaz.
 */
export async function settleSource(deps: FinanceDeps, ctx: Ctx, entry: LedgerRow, source: { readonly source_type: string; readonly source_id: string }): Promise<void> {
  if (!source.source_type || !source.source_id) return
  const where = { source_type: source.source_type, source_id: source.source_id, status: 'posted' as const }
  const payments = await deps.t.payments.find(where)
  if (!payments.length) return
  const ids = new Set([...payments, ...(await deps.t.invoices.find(where))].map((d) => d.id))
  const others = (await deps.t.ledger.find({ partner_id: entry.partner_id })).filter(
    (e) => e.id !== entry.id && ids.has(e.doc_id) && (e.doc_type === 'payment' || e.doc_type === 'invoice') && e.currency_code === entry.currency_code && Number(e.residual) > 0
  )
  if (others.length) await settleAgainst(deps, ctx, entry, others)
}

/** Hareketi karşı taraftaki belirli hareketlerin açık tutarıyla kapatır. */
export async function settleAgainst(deps: FinanceDeps, ctx: Ctx, entry: LedgerRow, others: readonly LedgerRow[]) {
  const debit = isDebit(entry)
  const own = await entryItems(deps, entry)
  const other: OpenItem[] = []
  for (const e of others) if (isDebit(e) !== debit) other.push(...(await entryItems(deps, e)))
  await applyMatches(deps, ctx, debit ? matchSlices(own, other) : matchSlices(other, own), true)
}

/** Belgenin cari hareketlerini kapatmalarını geri alarak ters çevirir (iş kuralı 7). */
export async function reverseEntry(
  deps: FinanceDeps,
  ctx: Ctx,
  entry: LedgerRow,
  reversal: Pick<LedgerRow, 'doc_type' | 'date' | 'description'>
): Promise<void> {
  for (const m of await matchesOfEntry(deps, entry.id)) await undoMatch(deps, ctx, m)
  await deps.t.ledger.update({ id: entry.id }, { residual: '0.00' })
  await deps.t.ledger.insert({
    ...entry,
    ...reversal,
    id: ctx.newId(),
    due_date: reversal.date,
    debit: entry.credit,
    credit: entry.debit,
    residual: '0.00',
    created_at: ctx.now().toISOString(),
  })
}

// --- Sorgu ve komutlar --------------------------------------------------------------------------

export function settlementQueryHandlers(deps: FinanceDeps) {
  const partner = validator((r) => ({ partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' }))
  const open: QueryHandlerRegistration<{ partnerId: string }, OpenItemDto[]> = {
    query: GetOpenItems,
    access: LEDGER_READ,
    validate: partner,
    handle: async (input) => toOpenItems(deps, await openItems(deps, input.partnerId)),
  }
  const list: QueryHandlerRegistration<{ partnerId: string }, SettlementDto[]> = {
    query: ListSettlements,
    access: LEDGER_READ,
    validate: partner,
    handle: async (input) => toSettlements(deps, await deps.t.reconciliations.find({ partner_id: input.partnerId })),
  }
  return [open, list]
}

export function settlementCommandHandlers(deps: FinanceDeps) {
  const fifo: CommandHandlerRegistration<{ partnerId: string }, { matched: number }> = {
    command: ReconcilePartner,
    access: SETTLE,
    validate: validator((r) => ({ partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' })),
    async handle(input, ctx) {
      let matched = 0
      for (const p of (await openItems(deps, input.partnerId)).filter((i) => isSettling(i.entry.doc_type)))
        matched += (await settleFifo(deps, ctx, p.entry)).length
      ctx.audit.resource('finance.partner-ledger', input.partnerId, { matched: { after: matched } })
      return { matched }
    },
  }
  type Pair = { debitEntryId: string; creditEntryId: string; amount?: string }
  const pair: CommandHandlerRegistration<Pair, { matched: number }> = {
    command: ReconcileEntries,
    access: SETTLE,
    validate: validator((r) => {
      const amount = readAmount(r, 'amount', false)
      return {
        debitEntryId: r.text('debitEntryId', { required: true, pattern: ID }) ?? '',
        creditEntryId: r.text('creditEntryId', { required: true, pattern: ID }) ?? '',
        ...(amount ? { amount } : {}),
      }
    }),
    async handle(input, ctx) {
      const debit = await deps.t.ledger.findOne({ id: input.debitEntryId })
      const credit = await deps.t.ledger.findOne({ id: input.creditEntryId })
      if (!debit || !credit) throw new NotFoundError(__('Cari hareket bulunamadı.'))
      if (debit.partner_id !== credit.partner_id) throw new DomainError(__('Farklı carilerin hareketleri kapatılamaz.'))
      if (!isDebit(debit) || isDebit(credit)) throw new DomainError(__('Bir borç ve bir alacak hareketi seçin.'))
      if (debit.currency_code !== credit.currency_code)
        throw new DomainError(__('Farklı para birimindeki hareketler birbirini kapatamaz.'))
      const [debits, credits] = [await entryItems(deps, debit), await entryItems(deps, credit)]
      const limit = input.amount ? Money.parse(input.amount, debit.currency_code) : undefined
      const matches = limit?.isZero() ? [] : matchSlices(debits, credits, limit)
      if (!matches.length) throw new DomainError(__('Seçilen hareketlerde kapatılacak açık tutar yok.'))
      const total = matches.reduce((s, m) => s.add(m.amount), Money.zero(debit.currency_code))
      if (limit && total.compare(limit) < 0)
        throw new DomainError(__('Bu iki hareket en çok {total} kapatılabilir.', { total: total.toString() }))
      await applyMatches(deps, ctx, matches, false)
      ctx.audit.resource('finance.partner-ledger', debit.partner_id, {
        matched: { after: `${debit.doc_no} / ${credit.doc_no}: ${total.toString()}` },
      })
      return { matched: matches.length }
    },
  }
  const undo: CommandHandlerRegistration<{ id: string }, void> = {
    command: UndoReconciliation,
    access: SETTLE,
    validate: validator((r) => ({ id: readId(r, 'id') ?? '' })),
    async handle(input, ctx) {
      const row = await deps.t.reconciliations.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kapatma bulunamadı; daha önce geri alınmış olabilir.'))
      await undoMatch(deps, ctx, row)
      ctx.audit.resource('finance.reconciliation', row.id, { amount: { before: row.amount_currency } })
    },
  }
  return [fifo, pair, undo]
}
