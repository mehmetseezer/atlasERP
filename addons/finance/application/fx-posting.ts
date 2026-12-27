/**
 * Kapatmada oluşan kur farkının kaydı (Modül Kitapçığı finance, iş kuralı 8). Fark cari harekete yerel tutarla
 * yazılır; böylece dövizi kapanan carinin TL bakiyesi de kapanır. Kapatma geri alınınca kayıt ters çevrilir;
 * kur farkı faturası kesinleşince kaydın yerini fatura alır.
 */
import { ConflictError, DomainError, Money, __, sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { CanPostOnDate, FxDifferenceCancelledV1, FxDifferencePostedV1 } from '../contracts/index.ts'
import { TYPE_INFO } from '../domain/invoice.ts'
import { FX_DIFFERENCE_SEQUENCE, FX_SOURCE, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import type { FxDifferenceRow, InvoiceRow, LedgerRow, ReconciliationRow } from './rows.ts'

const local = (text: string) => Money.parse(text, LOCAL_CURRENCY)

/** Kapatma tarihi; o gün kapalı dönemdeyse bugün */
async function postingDate(ctx: HandlerContext, date: string, id: string): Promise<string> {
  const check = await ctx.extensions.check(CanPostOnDate, { date, documentType: 'fx_difference', documentId: id })
  return check.allow ? date : today(ctx)
}

async function writeLedger(deps: FinanceDeps, ctx: HandlerContext, d: FxDifferenceRow, date: string, reverse = false): Promise<void> {
  const amount = local(d.amount)
  const abs = (amount.isNegative() ? amount.negate() : amount).toDecimalString()
  const debit = amount.isNegative() === reverse
  await deps.t.ledger.insert({
    id: ctx.newId(),
    company_id: ctx.companyId!,
    partner_id: d.partner_id,
    date,
    due_date: date,
    doc_type: reverse ? 'fx_difference_cancel' : 'fx_difference',
    doc_id: d.id,
    doc_no: d.number,
    description: `Kur farkı${reverse ? ' iptali' : ''}: ${d.description}`,
    debit: debit ? abs : '0.00',
    credit: debit ? '0.00' : abs,
    currency_code: d.currency_code,
    amount_currency: '0.00',
    rate: '1',
    residual: '0.00',
    is_opening: 0,
    instrument_id: null,
    created_at: ctx.now().toISOString(),
  })
}

async function post(deps: FinanceDeps, ctx: HandlerContext, d: FxDifferenceRow): Promise<void> {
  await writeLedger(deps, ctx, d, d.date)
  ctx.publish(FxDifferencePostedV1, {
    differenceId: d.id,
    differenceNo: d.number,
    date: d.date,
    partnerId: d.partner_id,
    partnerRole: d.partner_role,
    currencyCode: d.currency_code,
    amount: d.amount,
    description: d.description,
  })
}

async function reverse(deps: FinanceDeps, ctx: HandlerContext, d: FxDifferenceRow, status: 'cancelled' | 'invoiced', reason: string): Promise<void> {
  const date = today(ctx) > d.date ? today(ctx) : d.date
  await deps.t.fxDifferences.update({ id: d.id }, { status, updated_at: ctx.now().toISOString() })
  await writeLedger(deps, ctx, d, date, true)
  ctx.publish(FxDifferenceCancelledV1, { differenceId: d.id, differenceNo: d.number, date, reason })
}

/** Kapatmanın farkını yazar; farkı olmayan kapatmada bir şey yapmaz. */
export async function postFxDifference(deps: FinanceDeps, ctx: HandlerContext, r: ReconciliationRow, debit: LedgerRow, credit: LedgerRow): Promise<void> {
  if (local(r.fx_diff).isZero()) return
  const invoices: InvoiceRow[] = []
  for (const e of [debit, credit]) {
    const invoice = e.doc_type === 'invoice' ? await deps.t.invoices.findOne({ id: e.doc_id }) : undefined
    if (invoice) invoices.push(invoice)
  }
  // Fatura yoksa (avans iadesi gibi) paranın ilk hareketi carinin hangi hesabında olduğunu söyler.
  const first = debit.date <= credit.date ? debit : credit
  const role = invoices[0] ? TYPE_INFO[invoices[0].type].role : first === debit ? 'supplier' : 'customer'
  const now = ctx.now().toISOString()
  const id = ctx.newId()
  const date = await postingDate(ctx, r.date, id)
  const row: FxDifferenceRow = {
    id,
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(FX_DIFFERENCE_SEQUENCE.code, { date }),
    date,
    partner_id: r.partner_id,
    partner_role: role,
    reconciliation_id: r.id,
    invoice_id: invoices[0]?.id ?? null,
    description: `${debit.doc_no} / ${credit.doc_no}`,
    currency_code: r.currency_code,
    amount_currency: r.amount_currency,
    amount: r.fx_diff,
    status: 'posted',
    created_at: now,
    updated_at: now,
  }
  await deps.t.fxDifferences.insert(row)
  await post(deps, ctx, row)
}

/** Farkın silinmemiş ve iptal edilmemiş kur farkı faturası */
export const fxInvoiceOf = async (deps: FinanceDeps, differenceId: string): Promise<InvoiceRow | undefined> =>
  (await deps.t.invoices.find({ source_module: FX_SOURCE.module, source_type: FX_SOURCE.type, source_id: differenceId })).find((i) => i.status !== 'cancelled')

/** Kapatma geri alınırken farkı ters çevirir. */
export async function undoFxDifference(deps: FinanceDeps, ctx: HandlerContext, reconciliationId: string): Promise<void> {
  const d = (await deps.t.fxDifferences.find({ reconciliation_id: reconciliationId })).find((x) => x.status !== 'cancelled')
  if (!d) return
  const invoice = await fxInvoiceOf(deps, d.id)
  if (invoice)
    throw new ConflictError(
      __('{number} kur farkının faturası var ({number2}); önce faturayı iptal edin ya da taslağı silin.', { number: d.number, number2: invoice.number ?? 'taslak' })
    )
  await reverse(deps, ctx, d, 'cancelled', sourceText('Kapatma geri alındı'))
}

export const isFxInvoice = (r: Pick<InvoiceRow, 'source_module' | 'source_type'>) => r.source_module === FX_SOURCE.module && r.source_type === FX_SOURCE.type

/** Kesinleşecek kur farkı faturasının farkı; faturanın tutarı farktan KDV yuvarlaması kadar sapabilir. */
export async function fxDifferenceFor(deps: FinanceDeps, r: InvoiceRow): Promise<FxDifferenceRow> {
  const d = await deps.t.fxDifferences.lockForUpdate({ id: r.source_id })
  if (d?.status !== 'posted') throw new ConflictError(__('Bu faturanın kur farkı kaydı iptal edilmiş ya da başka faturaya bağlanmış.'))
  const signed = r.type === 'sale' ? local(r.payable_local) : local(r.payable_local).negate()
  const gap = signed.subtract(local(d.amount))
  const abs = gap.isNegative() ? gap.negate() : gap
  if (r.partner_id !== d.partner_id || abs.compare(local('0.05')) > 0)
    throw new DomainError(__('Fatura {number} kur farkının carisi ve tutarıyla ({amount} TL) aynı olmalı.', { number: d.number, amount: d.amount }))
  return d
}

/** Kesinleşen kur farkı faturası kaydın yerini alır; açık kalem oluşturmaz. */
export async function applyFxInvoice(deps: FinanceDeps, ctx: HandlerContext, r: InvoiceRow, d: FxDifferenceRow): Promise<void> {
  await reverse(deps, ctx, d, 'invoiced', sourceText('Kur farkı faturası kesinleşti'))
  await deps.t.invoices.update({ id: r.id }, { residual: '0.00' })
  await deps.t.installments.update({ invoice_id: r.id }, { residual: '0.00' })
}

/** Kur farkı faturası iptal edilince fark yeniden cari harekete yazılır. */
export async function restoreFxDifference(deps: FinanceDeps, ctx: HandlerContext, r: InvoiceRow): Promise<void> {
  const d = await deps.t.fxDifferences.lockForUpdate({ id: r.source_id })
  if (d?.status !== 'invoiced') return
  const date = await postingDate(ctx, today(ctx), d.id)
  await deps.t.fxDifferences.update({ id: d.id }, { status: 'posted', date, updated_at: ctx.now().toISOString() })
  await post(deps, ctx, { ...d, status: 'posted', date })
}
