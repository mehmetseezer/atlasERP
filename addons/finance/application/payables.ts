/**
 * Ödenecekler (ADR-0081): satıcı faturaları, ödeme talepleri, verilen çek ve senetler ile düzenli ödemeler tek listede,
 * vade sırasıyla; her satırda o güne kadar ödenince kalan para. Ödemesi durdurulan fatura listede görünür, paradan düşülmez.
 */
import { ConflictError, DomainError, Money, NotFoundError, __, sourceText } from '@atlas/kernel'
import type { CommandHandlerRegistration, QueryHandlerRegistration } from '@atlas/sdk'
import { GetPayables, HoldVendorBill, ReleaseVendorBill, type InvoiceDetailDto, type PayableBucketDto, type PayableKindDto, type PayableRowDto, type PayablesDto } from '../contracts/index.ts'
import { isPurchase } from '../domain/invoice.ts'
import { openSlicesAt, placeOf } from './aging.ts'
import { cashPosition, localConverter } from './cash-position.ts'
import { INVOICE_RESOURCE, LOCAL_CURRENCY, allowed, today, type FinanceDeps } from './deps.ts'
import { readRef, validator, type Ref } from './documents.ts'
import { addDays } from './format.ts'
import { partnerNames, vendorBillDetail } from './invoices.ts'
import { dueDates } from './planned-payments.ts'
import { invoiceTypes } from './settlement.ts'

const READ = { permission: 'finance.payment.read' } as const
const HOLD = { permission: 'finance.vendor-bill.hold' } as const
const BUCKETS: readonly PayableBucketDto[] = ['overdue', 'week', 'next', 'later']

/** Hafta pazar biter. */
const weekEnd = (day: string) => addDays(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7)
function bucketOf(due: string, day: string): PayableBucketDto {
  const end = weekEnd(day)
  if (due < day) return 'overdue'
  return due <= end ? 'week' : due <= addDays(end, 7) ? 'next' : 'later'
}

interface Item {
  readonly kind: PayableKindDto
  readonly id: string
  readonly partnerId: string | null
  readonly title: string
  readonly docNo: string
  readonly dueDate: string
  readonly amount: Money
  readonly local: Money
  readonly holdReason: string
  readonly run: PayableRowDto['run']
}

export function payableQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<{ days?: number }, PayablesDto> = {
    query: GetPayables,
    access: READ,
    validate: validator((r) => {
      const days = r.int('days', { min: 1, max: 365 })
      return days === undefined ? {} : { days }
    }),
    async handle({ days = 30 }, ctx) {
      const day = today(ctx)
      const until = addDays(day, days)
      const { toLocal } = localConverter(deps, day)
      const [canRequests, canInstruments] = await Promise.all([allowed(ctx, 'finance.payment-request.read'), allowed(ctx, 'finance.instrument.read')])
      const items: Item[] = []

      const slices = await openSlicesAt(deps, await deps.t.ledger.find({}), day)
      const types = await invoiceTypes(deps, slices.map((s) => s.entry))
      const owed = slices.filter((s) => {
        const place = placeOf(s, types)
        return place.side === 'payable' && !place.unapplied && s.dueDate <= until
      })
      const plans = await deps.t.plannedPayments.find({ is_active: 1 })
      const dates = await dueDates(deps, plans, until)
      const instruments = canInstruments ? await deps.t.instruments.select({ where: { direction: 'issued', state: 'issued', due_date: { before: addDays(until, 1) } } }) : []
      const [names, held, runs] = await Promise.all([
        partnerNames(deps, [...new Set([...owed.map((s) => s.entry.partner_id), ...instruments.map((i) => i.partner_id), ...plans.flatMap((p) => p.partner_id ?? [])])]),
        deps.t.invoices.select({ where: { status: 'posted', hold_reason: { notIn: [''] } } }).then((rows) => new Map(rows.map((i) => [i.id, i.hold_reason]))),
        draftRuns(deps),
      ])
      const name = (id: string | null) => names.get(id ?? '')?.name ?? ''
      for (const s of owed)
        items.push({
          kind: 'bill',
          id: s.entry.doc_id,
          partnerId: s.entry.partner_id,
          title: name(s.entry.partner_id),
          docNo: s.entry.doc_no,
          dueDate: s.dueDate,
          amount: s.amount.negate(),
          local: await toLocal(s.amount.negate(), s.local.negate()),
          holdReason: held.get(s.entry.doc_id) ?? '',
          run: runs.get(s.entry.doc_id) ?? null,
        })
      for (const i of instruments)
        items.push({
          kind: 'instrument',
          id: i.id,
          partnerId: i.partner_id,
          title: name(i.partner_id),
          docNo: i.serial_no,
          dueDate: i.due_date,
          amount: Money.parse(i.amount, i.currency_code),
          local: await toLocal(Money.parse(i.amount, i.currency_code), Money.parse(i.amount_local, LOCAL_CURRENCY)),
          holdReason: '',
          run: null,
        })
      if (canRequests) {
        // Bordro gibi tek belgeden çıkan talepler tek satırdır; kişi kişi dökümü ödeme talepleri sayfasındadır.
        const requests = await deps.t.paymentRequests.select({ where: { status: 'open', due_date: { before: addDays(until, 1) } } })
        for (const group of Map.groupBy(requests, (r) => `${r.source_type}|${r.source_no}|${r.due_date}`).values()) {
          const [first] = group as [(typeof group)[number]]
          const amount = group.reduce((sum, r) => sum.add(Money.parse(r.amount, r.currency_code)), Money.zero(first.currency_code))
          const title = group.length > 1 ? __('{count} kişi', { count: group.length }) : first.payee_name
          items.push({ kind: 'request', id: first.id, partnerId: null, title, docNo: first.source_no, dueDate: first.due_date, amount, local: amount, holdReason: '', run: null })
        }
      }
      for (const p of plans)
        for (const dueDate of dates.get(p.id) ?? []) {
          const amount = Money.parse(p.amount, LOCAL_CURRENCY)
          items.push({ kind: 'planned', id: p.id, partnerId: p.partner_id, title: p.name, docNo: name(p.partner_id), dueDate, amount, local: amount, holdReason: '', run: null })
        }

      items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title, 'tr') || a.docNo.localeCompare(b.docNo))
      const available = await cashPosition(deps, ctx, day, toLocal)
      const totals = Object.fromEntries(BUCKETS.map((b) => [b, Money.zero(LOCAL_CURRENCY)])) as Record<PayableBucketDto, Money>
      let [remaining, stopped] = [available, Money.zero(LOCAL_CURRENCY)]
      let shortOn: string | null = null
      const rows = items.map((i): PayableRowDto => {
        const bucket = bucketOf(i.dueDate, day)
        if (i.holdReason) stopped = stopped.add(i.local)
        else {
          totals[bucket] = totals[bucket].add(i.local)
          if (remaining) remaining = remaining.subtract(i.local)
          if (remaining?.isNegative()) shortOn ??= i.dueDate < day ? day : i.dueDate
        }
        return {
          kind: i.kind,
          id: i.id,
          partnerId: i.partnerId,
          title: i.title,
          docNo: i.docNo,
          dueDate: i.dueDate,
          bucket,
          amount: i.amount.toDecimalString(),
          currencyCode: i.amount.currency,
          amountLocal: i.local.toDecimalString(),
          remaining: remaining && !i.holdReason ? remaining.toDecimalString() : null,
          holdReason: i.holdReason,
          run: i.run,
        }
      })
      return {
        today: day,
        until,
        available: available?.toDecimalString() ?? null,
        totals: Object.fromEntries(BUCKETS.map((b) => [b, totals[b].toDecimalString()])) as Record<PayableBucketDto, string>,
        held: stopped.toDecimalString(),
        shortOn,
        rows,
        hidden: [...(canRequests ? [] : ['request' as const]), ...(canInstruments ? [] : ['instrument' as const])],
      }
    },
  }
  return [list]
}

/** Taslak ödeme önerisinde seçili faturalar */
async function draftRuns(deps: FinanceDeps): Promise<ReadonlyMap<string, { id: string; number: string }>> {
  const out = new Map<string, { id: string; number: string }>()
  for (const run of await deps.t.paymentRuns.find({ status: 'draft' }))
    for (const l of await deps.t.paymentRunLines.find({ run_id: run.id, selected: 1 })) out.set(l.invoice_id, { id: run.id, number: run.number })
  return out
}

export function payableCommandHandlers(deps: FinanceDeps) {
  const lock = async (id: string) => {
    const r = await deps.t.invoices.lockForUpdate({ id })
    if (!r || !isPurchase(r.type)) throw new NotFoundError(__('Alış faturası bulunamadı.'))
    return r
  }
  const hold: CommandHandlerRegistration<Ref & { reason: string }, InvoiceDetailDto> = {
    command: HoldVendorBill,
    access: HOLD,
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 300 }) ?? '' })),
    async handle({ id, version, reason }, ctx) {
      const r = await lock(id)
      if (r.status !== 'posted' || Number(r.residual) <= 0) throw new ConflictError(__('Yalnızca kesinleşmiş ve ödenmemiş faturanın ödemesi durdurulur.'))
      const run = (await draftRuns(deps)).get(id)
      if (run) throw new DomainError(__('Fatura {number} ödeme önerisinde seçili; önce öneriden çıkarın.', { number: run.number }))
      const now = ctx.now().toISOString()
      await deps.t.invoices.updateVersioned({ id }, version, { hold_reason: reason, hold_at: now, hold_by: ctx.principal?.userId ?? null, updated_at: now })
      await ctx.activity.note(INVOICE_RESOURCE, id, sourceText('Ödeme durduruldu: {reason}', { reason }))
      ctx.audit.resource(INVOICE_RESOURCE, id, { hold: { before: r.hold_reason, after: reason } })
      return vendorBillDetail(deps, id)
    },
  }
  const release: CommandHandlerRegistration<Ref, InvoiceDetailDto> = {
    command: ReleaseVendorBill,
    access: HOLD,
    validate: validator(readRef),
    async handle({ id, version }, ctx) {
      const r = await lock(id)
      if (!r.hold_reason) throw new ConflictError(__('Faturanın ödemesi durdurulmamış.'))
      await deps.t.invoices.updateVersioned({ id }, version, { hold_reason: '', hold_at: '', hold_by: null, updated_at: ctx.now().toISOString() })
      await ctx.activity.note(INVOICE_RESOURCE, id, sourceText('Ödeme yeniden açıldı.'))
      ctx.audit.resource(INVOICE_RESOURCE, id, { hold: { before: r.hold_reason, after: '' } })
      return vendorBillDetail(deps, id)
    },
  }
  return [hold, release]
}
