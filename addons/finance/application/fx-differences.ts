/** Kur farkı raporu ve kur farkı faturası taslağı (Modül Kitapçığı finance, "Raporlar", kabul 5). */
import { AuthorizationError, ConflictError, DomainError, Money, NotFoundError, ratio, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { CreateFxInvoice, GetFxDifferences, type FxDifferenceReportDto, type InvoiceLineInput } from '../contracts/index.ts'
import { parseRate } from '../domain/invoice.ts'
import { FX_SOURCE, INVOICE_RESOURCE, LOCAL_CURRENCY, REPORT_READ, allowed, today, type FinanceDeps } from './deps.ts'
import { validator } from './documents.ts'
import { fxInvoiceOf } from './fx-posting.ts'
import { SIDES, createInvoice, partnerNames } from './invoices.ts'
import { periodOf, readPeriod, type PeriodInput } from './reports.ts'
import type { FxDifferenceRow } from './rows.ts'

const tl = (text: string) => Money.parse(text, LOCAL_CURRENCY)
const zero = () => Money.zero(LOCAL_CURRENCY)

export function fxDifferenceQueryHandlers(deps: FinanceDeps) {
  const report: QueryHandlerRegistration<PeriodInput, FxDifferenceReportDto> = {
    query: GetFxDifferences,
    access: REPORT_READ,
    validate: validator(readPeriod),
    async handle(input, ctx) {
      const { from, to } = periodOf(input, today(ctx))
      const rows = (await deps.t.fxDifferences.find({}, { orderBy: [['date', 'desc'], ['number', 'desc']] })).filter(
        (d) => d.date >= from && d.date <= to && d.status !== 'cancelled'
      )
      const [names, invoices] = await Promise.all([
        partnerNames(deps, [...new Set(rows.map((r) => r.partner_id))]),
        deps.t.invoices.find({ source_module: FX_SOURCE.module, source_type: FX_SOURCE.type }),
      ])
      const byDifference = new Map(invoices.filter((i) => i.status !== 'cancelled').map((i) => [i.source_id, i]))
      const sum = (sign: (m: Money) => boolean) => rows.reduce((s, d) => (sign(tl(d.amount)) ? s.add(tl(d.amount)) : s), zero())
      return {
        from,
        to,
        gain: sum((m) => !m.isNegative()).toDecimalString(),
        loss: sum((m) => m.isNegative()).negate().toDecimalString(),
        rows: rows.map((d) => {
          const invoice = byDifference.get(d.id)
          return {
            id: d.id,
            number: d.number,
            date: d.date,
            partnerId: d.partner_id,
            partnerName: names.get(d.partner_id)?.name ?? '',
            partnerRole: d.partner_role,
            description: d.description,
            currencyCode: d.currency_code,
            amountCurrency: d.amount_currency,
            amount: d.amount,
            status: d.status,
            invoice: invoice ? { id: invoice.id, number: invoice.number ?? '', type: invoice.type === 'purchase' ? 'purchase' : 'sale' } : null,
            canInvoice: !invoice && !!d.invoice_id,
          }
        }),
      }
    },
  }
  return [report]
}

/**
 * Fark KDV dahil tutar üzerinden oluşur; asıl faturanın KDV oranlarına bölünüp KDV'si içinden ayrılır
 * (KDV Genel Uygulama Tebliği III/A-5.3).
 */
async function linesOf(deps: FinanceDeps, d: FxDifferenceRow, amount: Money): Promise<InvoiceLineInput[]> {
  const taxes = (await deps.t.invoiceTaxes.find({ invoice_id: d.invoice_id! })).filter((t) => t.tax_type === 'vat')
  const description = sourceText('Kur farkı: {description}', { description: d.description })
  const base = { description, qty: '1', accountRole: 'service' as const }
  // Yalnızca oranların ağırlığı kullanılır; asıl fatura dövizli olduğundan tutarlar TL sayılmaz.
  const gross = taxes.map((t) => tl(t.base_amount).add(tl(t.amount)))
  if (!gross.some((g) => !g.isZero())) return [{ ...base, unitPrice: amount.toDecimalString(), taxIds: [] }]
  const shares = amount.allocate(gross.map((g) => g.amount))
  return taxes.flatMap((t, i) => {
    const rate = parseRate(t.rate)
    const net = shares[i]!.multiply(ratio(rate.denominator, rate.denominator + rate.numerator))
    return net.isZero() ? [] : [{ ...base, unitPrice: net.toDecimalString(), taxIds: [t.tax_id], ...(t.exemption_code ? { exemptionCode: t.exemption_code } : {}) }]
  })
}

export function fxDifferenceCommandHandlers(deps: FinanceDeps) {
  const invoice: CommandHandlerRegistration<{ id: string }, { invoiceId: string; type: 'sale' | 'purchase' }> = {
    command: CreateFxInvoice,
    access: { permission: 'finance.fx.manage' },
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }, ctx: HandlerContext) {
      const d = await deps.t.fxDifferences.lockForUpdate({ id })
      if (!d) throw new NotFoundError(__('Kur farkı kaydı bulunamadı.'))
      if (d.status !== 'posted' || (await fxInvoiceOf(deps, id))) throw new ConflictError(__('Bu kur farkının faturası var ya da kaydı iptal edilmiş.'))
      if (!d.invoice_id) throw new DomainError(__('Fark bir faturadan doğmamış; kur farkı faturası açılamaz.'))
      const amount = tl(d.amount)
      const type = amount.isNegative() ? 'purchase' : 'sale'
      const side = type === 'sale' ? SIDES.sales : SIDES.purchase
      if (!(await allowed(ctx, side.perms.create))) throw new AuthorizationError(__('Bu türde fatura taslağı açma izniniz yok.'))
      const date = today(ctx)
      const invoiceId = await createInvoice(
        deps,
        ctx,
        side,
        {
          partnerId: d.partner_id,
          invoiceDate: date,
          dueDate: date,
          currencyCode: LOCAL_CURRENCY,
          notes: sourceText('{number} numaralı kur farkı ({amount_currency} {currency_code}, {description}).', { number: d.number, amount_currency: d.amount_currency, currency_code: d.currency_code, description: d.description }),
          lines: await linesOf(deps, d, amount.isNegative() ? amount.negate() : amount),
        },
        { source: { ...FX_SOURCE, id: d.id } }
      )
      await ctx.activity.note(INVOICE_RESOURCE, invoiceId, sourceText('{number} kur farkından taslak açıldı.', { number: d.number }))
      return { invoiceId, type }
    },
  }
  return [invoice]
}
