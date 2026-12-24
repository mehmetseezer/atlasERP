/**
 * Fatura raporları (Modül Kitapçığı finance, "Raporlar" ve iş kuralı 4): KDV dökümü, Ba/Bs mutabakatı
 * için cari toplamları ve faturalanmamış sevkler. Yalnızca kesinleşmiş faturalar sayılır; dövizli
 * fatura belge kuruyla TRY'ye çevrilir.
 */
import { Money, convertMoney } from '@atlas/kernel'
import type { InputReader, QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPartnerTurnover,
  GetVatReport,
  ListUninvoicedDispatches,
  UninvoicedDispatches,
  type PartnerTurnoverDto,
  type UninvoicedDispatchesDto,
  type VatDocumentDto,
  type VatReportDto,
  type VatRowDto,
  type VatWithholdingRowDto,
} from '../contracts/index.ts'
import { daysBetween } from '../domain/aging.ts'
import { TYPE_INFO, parseRate, type InvoiceType } from '../domain/invoice.ts'
import { LOCAL_CURRENCY, REPORT_READ, today, type FinanceDeps } from './deps.ts'
import { readAmount, readDate, validator } from './documents.ts'
import { partnerNames } from './invoices.ts'
import type { InvoiceRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const DEFAULT_THRESHOLD = '5000'
const zero = () => Money.zero(LOCAL_CURRENCY)
const text = (m: Money) => m.toDecimalString()
const toLocal = (amount: string, i: InvoiceRow) => {
  const m = Money.parse(amount, i.currency_code)
  return i.currency_code === LOCAL_CURRENCY ? m : convertMoney(m, i.rate, LOCAL_CURRENCY)
}

export type PeriodInput = { from?: string; to?: string }

export function readPeriod(r: InputReader): PeriodInput {
  const from = readDate(r, 'from')
  const to = readDate(r, 'to')
  if (from && to && from > to) r.issues.push({ path: 'to', message: 'bitiş başlangıçtan önce olamaz' })
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}

/** Boş uçlar: bitiş bugün, başlangıç bitişin ayının ilk günü. */
export function periodOf(input: PeriodInput, now: string): { from: string; to: string } {
  const to = input.to ?? (input.from && input.from > now ? input.from : now)
  return { from: input.from ?? `${to.slice(0, 7)}-01`, to }
}

const postedIn = async (deps: FinanceDeps, p: { from: string; to: string }) =>
  (await deps.t.invoices.find({ status: 'posted' }, { orderBy: [['invoice_date', 'asc']] })).filter(
    (i) => i.invoice_date >= p.from && i.invoice_date <= p.to
  )

class Group {
  readonly docs = new Set<string>()
  base = zero()
  vat = zero()
  withheld = zero()
  add(id: string, base: Money, vat: Money, withheld: Money) {
    this.docs.add(id)
    this.base = this.base.add(base)
    this.vat = this.vat.add(vat)
    this.withheld = this.withheld.add(withheld)
  }
}
const groupIn = (groups: Map<string, Group>, key: string) => {
  const found = groups.get(key)
  if (found) return found
  const created = new Group()
  groups.set(key, created)
  return created
}

/**
 * Alışta KDV'nin tamamı indirilir: tevkif edilen kısım 2 No.lu beyannameyle ayrıca ödenir. Satışta ve
 * iadelerde yalnızca tevkif edilmeyen kısım beyana girer.
 */
const declaredVat = (type: InvoiceType, g: Group) => (type === 'purchase' ? g.vat : g.vat.subtract(g.withheld))

const rateOrder = (a: VatRowDto, b: VatRowDto) => {
  const value = (r: string) => parseRate(r).numerator / parseRate(r).denominator
  return a.type.localeCompare(b.type) || value(b.rate) - value(a.rate) || a.exemptionCode.localeCompare(b.exemptionCode)
}

export function reportQueryHandlers(deps: FinanceDeps) {
  const vat: QueryHandlerRegistration<PeriodInput, VatReportDto> = {
    query: GetVatReport,
    access: REPORT_READ,
    validate: validator(readPeriod),
    async handle(input, ctx) {
      const period = periodOf(input, today(ctx))
      const invoices = await postedIn(deps, period)
      const [names, taxes] = await Promise.all([
        partnerNames(deps),
        invoices.length > 20
          ? deps.t.invoiceTaxes.find({ tax_type: 'vat' })
          : Promise.all(invoices.map((i) => deps.t.invoiceTaxes.find({ invoice_id: i.id, tax_type: 'vat' }))).then(
              (rows) => rows.flat()
            ),
      ])
      const byInvoice = Map.groupBy(taxes, (t) => t.invoice_id)
      const rates = new Map<string, Group>()
      const codes = new Map<string, Group>()
      const documents: VatDocumentDto[] = []
      for (const i of invoices)
        for (const t of byInvoice.get(i.id) ?? []) {
          const amounts = [
            toLocal(t.base_amount, i),
            toLocal(t.amount, i),
            toLocal(t.withheld_amount, i),
          ] as const
          groupIn(rates, `${i.type}|${t.rate}|${t.exemption_code}`).add(i.id, ...amounts)
          if (t.withholding_code) groupIn(codes, `${i.type}|${t.withholding_code}`).add(i.id, ...amounts)
          documents.push({
            invoiceId: i.id,
            number: i.number ?? '',
            date: i.invoice_date,
            type: i.type,
            partnerName: names.get(i.partner_id)?.name ?? '',
            rate: t.rate,
            base: text(amounts[0]),
            vat: text(amounts[1]),
            withholdingCode: t.withholding_code,
            withheld: text(amounts[2]),
            exemptionCode: t.exemption_code,
          })
        }
      let [output, inputVat, reverseCharge] = [zero(), zero(), zero()]
      const rows = [...rates].map(([key, g]): VatRowDto => {
        const [type, rate, exemptionCode] = key.split('|') as [InvoiceType, string, string]
        const declared = declaredVat(type, g)
        if (TYPE_INFO[type].direction === 'out') output = output.add(declared)
        else inputVat = inputVat.add(declared)
        if (type === 'purchase') reverseCharge = reverseCharge.add(g.withheld)
        return {
          type,
          rate,
          exemptionCode,
          count: g.docs.size,
          base: text(g.base),
          vat: text(g.vat),
          withheld: text(g.withheld),
          declared: text(declared),
        }
      })
      rows.sort(rateOrder)
      return {
        ...period,
        output: rows.filter((r) => TYPE_INFO[r.type].direction === 'out'),
        input: rows.filter((r) => TYPE_INFO[r.type].direction === 'in'),
        withholding: [...codes]
          .map(([key, g]): VatWithholdingRowDto => {
            const [type, code] = key.split('|') as [InvoiceType, string]
            return {
              type,
              code,
              count: g.docs.size,
              base: text(g.base),
              vat: text(g.vat),
              withheld: text(g.withheld),
            }
          })
          .sort((a, b) => a.type.localeCompare(b.type) || a.code.localeCompare(b.code)),
        totals: {
          output: text(output),
          input: text(inputVat),
          difference: text(output.subtract(inputVat)),
          reverseCharge: text(reverseCharge),
        },
        documents,
      }
    },
  }

  const turnover: QueryHandlerRegistration<
    PeriodInput & { side: 'ba' | 'bs'; threshold?: string },
    PartnerTurnoverDto
  > = {
    query: GetPartnerTurnover,
    access: REPORT_READ,
    validate: validator((r) => {
      const side = r.text('side', { required: true })
      if (side && side !== 'ba' && side !== 'bs') r.issues.push({ path: 'side', message: 'ba veya bs' })
      const threshold = readAmount(r, 'threshold', false)
      return { ...readPeriod(r), side: side as 'ba' | 'bs', ...(threshold ? { threshold } : {}) }
    }),
    async handle(input, ctx) {
      const period = periodOf(input, today(ctx))
      const threshold = Money.parse(input.threshold ?? DEFAULT_THRESHOLD, LOCAL_CURRENCY)
      // Ba: şirketin aldığı, Bs: düzenlediği belgeler; iade faturası düzenleyenin Bs'sindedir.
      const direction = input.side === 'ba' ? 'in' : 'out'
      const [invoices, names] = await Promise.all([postedIn(deps, period), partnerNames(deps)])
      const partners = new Map<string, { total: Money; count: number; taxNumber: string }>()
      for (const i of invoices) {
        if (TYPE_INFO[i.type].direction !== direction) continue
        const p = partners.get(i.partner_id) ?? { total: zero(), count: 0, taxNumber: '' }
        const profile = JSON.parse(i.tax_profile_snapshot || '{}') as { taxNumber?: string; nationalId?: string }
        partners.set(i.partner_id, {
          total: p.total.add(toLocal(i.subtotal, i)),
          count: p.count + 1,
          taxNumber: profile.taxNumber || profile.nationalId || p.taxNumber,
        })
      }
      const listed = [...partners].filter(([, p]) => p.total.compare(threshold) >= 0)
      return {
        side: input.side,
        ...period,
        threshold: text(threshold),
        rows: listed
          .sort(([, a], [, b]) => b.total.compare(a.total))
          .map(([partnerId, p]) => ({
            partnerId,
            partnerCode: names.get(partnerId)?.code ?? '',
            partnerName: names.get(partnerId)?.name ?? '',
            taxNumber: p.taxNumber,
            count: p.count,
            total: text(p.total),
          })),
        total: text(listed.reduce((s, [, p]) => s.add(p.total), zero())),
      }
    },
  }

  const dispatches: QueryHandlerRegistration<Record<string, never>, UninvoicedDispatchesDto> = {
    query: ListUninvoicedDispatches,
    access: { permission: 'finance.invoice.read' },
    async handle(_input, ctx) {
      const { invoiceDueDays: dueDays } = await loadSettings(deps)
      const found = await ctx.extensions.provide(UninvoicedDispatches, {})
      if (!found) return { available: false, dueDays, overdueCount: 0, rows: [] }
      const [names, now] = [await partnerNames(deps), today(ctx)]
      const rows = found
        .map((d) => {
          const days = daysBetween(d.date, now)
          return {
            ...d,
            partnerName: names.get(d.partnerId)?.name ?? '',
            days,
            overdue: dueDays > 0 && days > dueDays,
          }
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.dispatchNo.localeCompare(b.dispatchNo))
      return { available: true, dueDays, overdueCount: rows.filter((r) => r.overdue).length, rows }
    },
  }
  return [vat, turnover, dispatches]
}
