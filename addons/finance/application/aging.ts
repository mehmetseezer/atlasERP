/**
 * Belirli bir tarihteki açık kalemler ve yaşlandırma (Modül Kitapçığı finance, "Raporlar").
 *
 * Açık tutar, hareketin tutarından o tarihe kadarki kapatmalar düşülerek bulunur; böylece geçmiş
 * tarihli rapor sonradan yapılan tahsilatları saymaz. Vadesi geçen tutar da aynı kalemlerden
 * hesaplanır: bakiye listesi ile yaşlandırma aynı kuralı kullanır.
 */
import { Money, ratio, __ } from '@atlas/kernel'
import { ID, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetAgingReport, type AgingAmountsDto, type AgingReportDto, type AgingRowDto } from '../contracts/index.ts'
import { AGING_BUCKETS, bucketOf, daysBetween } from '../domain/aging.ts'
import { isSettling } from '../domain/settlement.ts'
import { TYPE_INFO, isReturn, type InvoiceType } from '../domain/invoice.ts'
import { LEDGER_READ, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { readDate, validator } from './documents.ts'
import { partnerNames } from './invoices.ts'
import type { InstallmentRow, LedgerRow } from './rows.ts'
import { invoiceTypes, isDebit } from './settlement.ts'

const zero = () => Money.zero(LOCAL_CURRENCY)

export interface OpenSlice {
  readonly entry: LedgerRow
  readonly dueDate: string
  /** Kalan tutar, belge para birimi; borç pozitif, alacak negatif */
  readonly amount: Money
  /** Kalan tutar, yerel para (hareketin kuruyla); borç pozitif, alacak negatif */
  readonly local: Money
}

/** Verilen hareketlerin `date` günü sonundaki açık kalemleri; faturada her taksit ayrı kalemdir. */
export async function openSlicesAt(
  deps: FinanceDeps,
  all: readonly LedgerRow[],
  date: string,
  partnerId?: string
): Promise<OpenSlice[]> {
  const entries = all.filter((e) => e.date <= date)
  // İptal edilen belge ile ters kaydı birbirini kapatır.
  const cancelled = new Set(entries.filter((e) => e.doc_type.endsWith('_cancel')).map((e) => e.doc_id))
  const live = entries.filter((e) => !e.doc_type.endsWith('_cancel') && !cancelled.has(e.doc_id))
  const settled = new Map<string, Money>()
  const add = (key: string, amount: Money) =>
    settled.set(key, (settled.get(key) ?? Money.zero(amount.currency)).add(amount))
  for (const r of await deps.t.reconciliations.find(partnerId ? { partner_id: partnerId } : {})) {
    if (r.date > date) continue
    const amount = Money.parse(r.amount_currency, r.currency_code)
    for (const [entryId, installmentId] of [
      [r.debit_entry_id, r.debit_installment_id],
      [r.credit_entry_id, r.credit_installment_id],
    ] as const) {
      add(entryId, amount)
      if (installmentId) add(`${entryId}|${installmentId}`, amount)
    }
  }
  const residual = (key: string, text: string, currency: string) => {
    const amount = Money.parse(text, currency)
    const paid = settled.get(key)
    return paid ? amount.subtract(paid) : amount
  }
  const open = live.filter((e) => !residual(e.id, e.amount_currency, e.currency_code).isZero())
  const installments = await installmentsOf(deps, open)
  return open.flatMap((entry) => {
    const total = Money.parse(entry.amount_currency, entry.currency_code)
    const signed = isDebit(entry)
      ? Money.parse(entry.debit, LOCAL_CURRENCY)
      : Money.parse(entry.credit, LOCAL_CURRENCY).negate()
    const parts = installments.get(entry.doc_id)
    const slices = parts
      ? parts.map((i) => ({
          dueDate: i.due_date,
          left: residual(`${entry.id}|${i.id}`, i.amount, entry.currency_code),
        }))
      : [{ dueDate: entry.due_date, left: residual(entry.id, entry.amount_currency, entry.currency_code) }]
    return slices
      .filter((s) => !s.left.isZero())
      .map((s) => ({ entry, dueDate: s.dueDate, amount: isDebit(entry) ? s.left : s.left.negate(), local: signed.multiply(ratio(s.left.amount, total.amount)) }))
  })
}

/** Faturaların taksitleri (fatura kimliğine göre); az sayıdaysa tek tek, çoksa topluca okunur. */
async function installmentsOf(
  deps: FinanceDeps,
  entries: readonly LedgerRow[]
): Promise<ReadonlyMap<string, readonly InstallmentRow[]>> {
  const ids = new Set(entries.filter((e) => e.doc_type === 'invoice').map((e) => e.doc_id))
  const rows =
    ids.size > 20
      ? await deps.t.installments.find({})
      : (await Promise.all([...ids].map((id) => deps.t.installments.find({ invoice_id: id })))).flat()
  const out = new Map<string, InstallmentRow[]>()
  for (const i of rows) {
    if (!ids.has(i.invoice_id)) continue
    const list = out.get(i.invoice_id)
    if (list) list.push(i)
    else out.set(i.invoice_id, [i])
  }
  return out
}

/**
 * Vadesi geçmiş açık tutar, hareketin yönüyle. Dağıtılmamış tahsilat/ödeme ve çekin vadesi yoktur; avans,
 * karşı yönde gecikmiş borç sayılmaz.
 */
export const overdueOf = (slices: readonly OpenSlice[], date: string): Money =>
  slices
    .filter((s) => !isSettling(s.entry.doc_type) && s.dueDate < date)
    .reduce((sum, s) => sum.add(s.local), zero())

// --- Yaşlandırma raporu -------------------------------------------------------------------------

export type Side = 'receivable' | 'payable'

/**
 * Kalemin rapordaki yeri: satış ve satış iadesi alacak, alış ve alış iadesi borç raporundadır. İade
 * ve dağıtılmamış tahsilat/ödeme vade dilimine girmez, düşülecek tutar olarak ayrı gösterilir.
 */
export function placeOf(s: OpenSlice, types: ReadonlyMap<string, InvoiceType>): { side: Side; unapplied: boolean } {
  const debit = isDebit(s.entry)
  if (isSettling(s.entry.doc_type)) return { side: debit ? 'payable' : 'receivable', unapplied: true }
  const type = types.get(s.entry.doc_id)
  if (!type) return { side: debit ? 'receivable' : 'payable', unapplied: false }
  return { side: TYPE_INFO[type].role === 'customer' ? 'receivable' : 'payable', unapplied: isReturn(type) }
}

type Sums = Record<(typeof AGING_BUCKETS)[number] | 'unapplied', Money>
const emptySums = (): Sums => ({
  notDue: zero(),
  d30: zero(),
  d60: zero(),
  d90: zero(),
  over90: zero(),
  unapplied: zero(),
})

export function agingAmounts(s: Sums): AgingAmountsDto {
  const overdue = s.d30.add(s.d60).add(s.d90).add(s.over90)
  const total = overdue.add(s.notDue)
  const text = (m: Money) => m.toDecimalString()
  return {
    notDue: text(s.notDue),
    d30: text(s.d30),
    d60: text(s.d60),
    d90: text(s.d90),
    over90: text(s.over90),
    overdue: text(overdue),
    total: text(total),
    unapplied: text(s.unapplied),
    net: text(total.subtract(s.unapplied)),
  }
}

/** Rapor satırları: carinin seçilen yöndeki açık kalemleri, vade dilimine göre */
export async function agingRows(
  deps: FinanceDeps,
  entries: readonly LedgerRow[],
  side: Side,
  asOf: string,
  partnerId?: string
): Promise<{ totals: Sums; partners: ReadonlyMap<string, { sums: Sums; oldest: number }> }> {
  const slices = await openSlicesAt(deps, entries, asOf, partnerId)
  const types = await invoiceTypes(
    deps,
    slices.map((s) => s.entry)
  )
  const totals = emptySums()
  const partners = new Map<string, { sums: Sums; oldest: number }>()
  for (const s of slices) {
    const place = placeOf(s, types)
    if (place.side !== side) continue
    const id = s.entry.partner_id
    const row = partners.get(id) ?? { sums: emptySums(), oldest: 0 }
    partners.set(id, row)
    const key = place.unapplied ? 'unapplied' : bucketOf(s.dueDate, asOf)
    // Raporun kendi yönü pozitiftir; düşülecek tutar ters yöndedir ve o da pozitif yazılır.
    const natural = side === 'receivable' ? s.local : s.local.negate()
    const value = place.unapplied ? natural.negate() : natural
    row.sums[key] = row.sums[key].add(value)
    totals[key] = totals[key].add(value)
    if (!place.unapplied) row.oldest = Math.max(row.oldest, daysBetween(s.dueDate, asOf))
  }
  return { totals, partners }
}

export function agingQueryHandlers(deps: FinanceDeps) {
  const report: QueryHandlerRegistration<{ side: Side; asOf?: string; partnerId?: string }, AgingReportDto> = {
    query: GetAgingReport,
    access: LEDGER_READ,
    validate: validator((r) => {
      const side = r.text('side', { required: true })
      if (side && side !== 'receivable' && side !== 'payable')
        r.issues.push({ path: 'side', message: __('receivable veya payable') })
      const asOf = readDate(r, 'asOf')
      const partnerId = r.text('partnerId', { pattern: ID })
      return { side: side as Side, ...(asOf ? { asOf } : {}), ...(partnerId ? { partnerId } : {}) }
    }),
    async handle(input, ctx) {
      const asOf = input.asOf ?? today(ctx)
      const [entries, names] = await Promise.all([
        deps.t.ledger.find(input.partnerId ? { partner_id: input.partnerId } : {}),
        partnerNames(deps),
      ])
      const { totals, partners } = await agingRows(deps, entries, input.side, asOf, input.partnerId)
      const rows: AgingRowDto[] = [...partners.entries()].map(([partnerId, p]) => ({
        partnerId,
        partnerCode: names.get(partnerId)?.code ?? '',
        partnerName: names.get(partnerId)?.name ?? '',
        oldestDays: p.oldest,
        ...agingAmounts(p.sums),
      }))
      rows.sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'tr'))
      return { side: input.side, asOf, rows, totals: agingAmounts(totals) }
    },
  }
  return [report]
}
