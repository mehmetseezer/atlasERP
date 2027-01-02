/**
 * Nakliyeci faturasının sefere eşleşmesi (ADR-0075). Fatura finansta kesinleşince, silinince ya da iptal edilince olayla
 * öğrenilir; seferin maliyeti anlaşılan tutardan gerçek fatura tutarına geçer.
 */
import { AuthorizationError, ConflictError, Money, NotFoundError, ValidationError, __, amountText, dateText, sourceText } from '@atlas/kernel'
import { compareDecimals, defineCommand, ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetInvoiceWork, GetTrip, LinkTripBill, ListTripBillChoices, UnlinkTripBill, type InvoiceWorkDto, type TripBillChoiceDto, type TripDetailDto } from '../contracts/index.ts'
import { CURRENCY } from '../domain/profit.ts'
import { invoicedAmount } from './charges.ts'
import type { LogisticsDeps } from './deps.ts'
import { recalculate, TRIP } from './flow.ts'
import type { TripBillRow } from './trip-bill-row.ts'
import type { TripRow } from './trip.ts'

const BILL = { permission: 'logistics.trip.bill' } as const
const DECIMAL = /^\d{1,13}([.,]\d{1,2})?$/
const tl = (v: string) => Money.parse(v, CURRENCY)
const total = (rows: readonly TripBillRow[]) => rows.reduce((sum, r) => sum.add(tl(r.amount)), Money.zero(CURRENCY))

/** Kesinleşen alış ya da alış iade faturası */
export interface InboundTripInvoice {
  readonly invoiceId: string
  readonly kind: 'purchase' | 'purchase_return'
  readonly number: string
  /** KDV hariç, TL */
  readonly net: string
  /** Taslağı seferden açılan faturada seferin kimliği */
  readonly tripId: string | null
  readonly returnOf: string | null
}
/** İç komut: finance.invoice-posted.v1 */
export const RecordTripInvoice = defineCommand<InboundTripInvoice, void>('logistics.record-trip-invoice.v1')
/** İç komut: finance.invoice-cancelled.v1 ve finance.invoice-draft-deleted.v1 */
export const ReverseInvoice = defineCommand<{ readonly invoiceId: string }, void>('logistics.reverse-invoice.v1')

const assertSystem = (ctx: HandlerContext) => {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca finans olayından yapılır.'))
}

export async function addTripBill({ t }: LogisticsDeps, ctx: HandlerContext, row: Pick<TripBillRow, 'trip_id' | 'invoice_id' | 'kind' | 'state' | 'number' | 'amount' | 'linked'>): Promise<void> {
  const now = ctx.now().toISOString()
  await t.tripBills.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...row, created_at: now, updated_at: now })
}

/** Seferin fatura bilgisini bağlı faturalardan yeniden yazar, kârı hesaplar. */
async function settle(deps: LogisticsDeps, ctx: HandlerContext, tripId: string): Promise<string | null> {
  const rows = await deps.t.tripBills.find({ trip_id: tripId }, { orderBy: [['created_at', 'asc']] })
  const main = rows.findLast((r) => r.kind === 'purchase')
  const posted = rows.filter((r) => r.state === 'posted')
  const billed = posted.some((r) => r.kind === 'purchase')
    ? total(posted.filter((r) => r.kind === 'purchase')).subtract(total(posted.filter((r) => r.kind === 'purchase_return'))).toDecimalString()
    : null
  await deps.t.trips.update({ id: tripId }, { bill_id: main?.invoice_id ?? null, bill_no: main?.number ?? '', billed_amount: billed, bill_linked: main?.linked ?? 0, updated_at: ctx.now().toISOString() })
  await recalculate(deps, tripId)
  return billed
}

/** Nakliyeciye ödenecek: anlaşılan tutar ve faturasına ekleyeceği giderler */
const agreedOf = (trip: Pick<TripRow, 'purchase_amount' | 'carrier_extra'>) => tl(trip.purchase_amount ?? '0').add(tl(trip.carrier_extra)).toDecimalString()

/** Gerçek tutar anlaşılandan farklıysa seferin sorumlusuna bildirilir. */
async function tellDifference({ t }: LogisticsDeps, ctx: HandlerContext, tripId: string, billed: string | null, number: string): Promise<void> {
  const trip = (await t.trips.findOne({ id: tripId }))!
  if (billed === null || trip.purchase_amount === null || compareDecimals(billed, agreedOf(trip)) === 0) return
  await ctx.notifications.notify([trip.manager_id], {
    kind: 'logistics.bill-difference',
    title: sourceText('Nakliyeci faturası anlaşılandan farklı'),
    body: sourceText('{trip} · {bill} · Anlaşılan {agreed} TL, faturalanan {billed} TL', { trip: trip.number, bill: number, agreed: agreedOf(trip), billed }),
    link: `/logistics/trips/${trip.id}`,
    resource: { type: TRIP, id: trip.id },
  })
}

/** Faturası bağlanabilecek sefer: piyasadan araç, iptal değil, duran faturası yok. */
export async function requireUnbilled({ t, s }: LogisticsDeps, id: string): Promise<TripRow> {
  const trip = await t.trips.lockForUpdate({ id })
  if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
  if (trip.source !== 'carrier') throw new ConflictError(__('Kendi aracımızla yapılan seferde nakliyeci faturası olmaz.'))
  if (trip.status === 'cancelled') throw new ConflictError(__('İptal edilen seferin faturası açılmaz.'))
  if (trip.bill_id && (await s.invoiceExists('purchase', trip.bill_id))) throw new ConflictError(__('Bu seferin nakliyeci faturası zaten var.'))
  return trip
}

/** Nakliyecinin faturaları ve bağlanmamış tutarları */
async function openBills({ t, s }: LogisticsDeps, trip: TripRow) {
  const carrier = (await t.carriers.findOne({ id: trip.carrier_id! }))!
  const bills = await s.incomingBills(carrier.partner_id)
  return Promise.all(bills.map(async (b) => ({ ...b, remaining: tl(b.net).subtract(total(await t.tripBills.find({ invoice_id: b.id }))).toDecimalString() })))
}

function readId(input: unknown, ...names: string[]) {
  const r = new InputReader(input)
  const values = Object.fromEntries(names.map((n) => [n, r.text(n, { required: true, pattern: ID }) ?? '']))
  return { r, values }
}

export function tripBillCommandHandlers(deps: LogisticsDeps, queries: () => QueryBus) {
  const { t } = deps
  const link: CommandHandlerRegistration<{ id: string; version: number; billId: string; amount?: string }, TripDetailDto> = {
    command: LinkTripBill,
    access: BILL,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const billId = r.text('billId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      const amount = r.text('amount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 2 ondalıklı sayı') })?.replace(',', '.') || undefined
      r.done()
      return { id, version, billId, ...(amount ? { amount } : {}) }
    },
    async handle({ id, version, billId, amount: given }, ctx) {
      const trip = await requireUnbilled(deps, id)
      const bill = (await openBills(deps, trip)).find((b) => b.id === billId)
      if (!bill) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'billId', message: __('bu nakliyecinin bağlanabilir faturası değil') }])
      const amount = given ?? bill.remaining
      if (compareDecimals(amount, '0') <= 0 || compareDecimals(amount, bill.remaining) > 0)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'amount', message: __('0’dan büyük, en çok {remaining} olabilir', { remaining: amountText(bill.remaining) }) }])
      await t.trips.updateVersioned({ id }, version, { updated_at: ctx.now().toISOString() })
      await t.tripBills.delete({ trip_id: id, invoice_id: billId })
      await addTripBill(deps, ctx, { trip_id: id, invoice_id: billId, kind: 'purchase', state: bill.posted ? 'posted' : 'draft', number: bill.number, amount: tl(amount).toDecimalString(), linked: 1 })
      const billed = await settle(deps, ctx, id)
      ctx.audit.resource(TRIP, id, { billId: { before: trip.bill_id, after: billId }, billedAmount: { before: trip.billed_amount, after: billed } })
      return queries().ask(GetTrip, { id })
    },
  }
  const unlink: CommandHandlerRegistration<{ id: string; version: number }, TripDetailDto> = {
    command: UnlinkTripBill,
    access: BILL,
    validate(input) {
      const { r, values } = readId(input, 'id')
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: values.id!, version }
    },
    async handle({ id, version }, ctx) {
      const trip = await t.trips.lockForUpdate({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      const rows = await t.tripBills.find({ trip_id: id })
      if (!rows.some((r) => r.linked === 1)) throw new ConflictError(__('Taslağı seferden açılan fatura ayrılmaz; finansta silin ya da iptal edin.'))
      await t.trips.updateVersioned({ id }, version, { updated_at: ctx.now().toISOString() })
      await t.tripBills.delete({ trip_id: id })
      await settle(deps, ctx, id)
      ctx.audit.resource(TRIP, id, { billId: { before: trip.bill_id, after: null }, billedAmount: { before: trip.billed_amount, after: null } })
      return queries().ask(GetTrip, { id })
    },
  }
  const record: CommandHandlerRegistration<InboundTripInvoice, void> = {
    command: RecordTripInvoice,
    access: BILL,
    async handle(input, ctx) {
      assertSystem(ctx)
      const updated_at = ctx.now().toISOString()
      const known = await t.tripBills.find({ invoice_id: input.invoiceId })
      const trips = new Set(known.map((r) => r.trip_id))
      if (input.kind === 'purchase') {
        // Elle bağlanan faturada tutarı kullanıcı bölmüştür; seferden açılan taslakta faturanın tamamı seferindir.
        // Taslak bağlandıktan sonra küçüldüyse bölüşüm fatura tutarına orantılı indirilir.
        const shrunk = compareDecimals(total(known).toDecimalString(), input.net) > 0
        const shares = known.length ? tl(input.net).allocate(known.map((r) => tl(r.amount).amount)) : []
        for (const [i, r] of known.entries()) {
          const amount = !r.linked ? input.net : shrunk ? shares[i]!.toDecimalString() : r.amount
          await t.tripBills.update({ id: r.id }, { state: 'posted', number: input.number, amount, updated_at })
        }
        if (!known.length && input.tripId && (await t.trips.findOne({ id: input.tripId, source: 'carrier' }))) {
          await addTripBill(deps, ctx, { trip_id: input.tripId, invoice_id: input.invoiceId, kind: 'purchase', state: 'posted', number: input.number, amount: input.net, linked: 0 })
          trips.add(input.tripId)
        }
      } else if (!known.length && input.returnOf) {
        const originals = (await t.tripBills.find({ invoice_id: input.returnOf, kind: 'purchase' }, { orderBy: [['created_at', 'asc']] })).filter((r) => compareDecimals(r.amount, '0') > 0)
        const parts = originals.length ? tl(input.net).allocate(originals.map((r) => tl(r.amount).amount)) : []
        for (const [i, r] of originals.entries()) {
          await addTripBill(deps, ctx, { trip_id: r.trip_id, invoice_id: input.invoiceId, kind: 'purchase_return', state: 'posted', number: input.number, amount: parts[i]!.toDecimalString(), linked: 0 })
          trips.add(r.trip_id)
        }
      }
      for (const id of trips) await tellDifference(deps, ctx, id, await settle(deps, ctx, id), input.number)
      const [first] = trips
      if (first) ctx.audit.resource(TRIP, first)
    },
  }
  const reverse: CommandHandlerRegistration<{ invoiceId: string }, void> = {
    command: ReverseInvoice,
    access: BILL,
    async handle({ invoiceId }, ctx) {
      assertSystem(ctx)
      const updated_at = ctx.now().toISOString()
      const trips = new Set([...(await t.tripBills.find({ invoice_id: invoiceId })).map((r) => r.trip_id), ...(await t.trips.find({ bill_id: invoiceId })).map((r) => r.id)])
      await t.tripBills.delete({ invoice_id: invoiceId })
      for (const id of trips) await settle(deps, ctx, id)
      // Müşteri faturası silinen ya da iptal edilen iş yeniden faturalanacaklar listesine döner.
      for (const o of await t.orders.find({ invoice_id: invoiceId })) {
        // İptal edilen işin yalnızca ek ücreti faturalanır; fatura kalkınca iş iptal kalır.
        await t.orders.updateVersioned({ id: o.id }, o.version, { ...(o.status === 'invoiced' ? { status: 'delivered' } : {}), invoice_id: null, updated_at })
        await ctx.notifications.notify([o.owner_id], {
          kind: 'logistics.invoice-reversed',
          title: sourceText('Taşıma işinin faturası kaldırıldı'),
          body: sourceText('{number} yeniden faturalanacak.', { number: o.number }),
          link: `/logistics/orders/${o.id}`,
          resource: { type: 'logistics.order', id: o.id },
        })
      }
      for (const c of await t.claims.find({ invoice_id: invoiceId })) await t.claims.updateVersioned({ id: c.id }, c.version, { invoice_id: null, updated_at })
      const [first] = trips
      if (first) ctx.audit.resource(TRIP, first)
    },
  }
  return [link, unlink, record, reverse]
}

export function tripBillQueryHandlers(deps: LogisticsDeps) {
  const { t, s } = deps
  const choices: QueryHandlerRegistration<{ id: string }, readonly TripBillChoiceDto[]> = {
    query: ListTripBillChoices,
    access: BILL,
    validate(input) {
      const { r, values } = readId(input, 'id')
      r.done()
      return { id: values.id! }
    },
    async handle({ id }) {
      const trip = await t.trips.findOne({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (!trip.carrier_id) return []
      return (await openBills(deps, trip))
        .filter((b) => compareDecimals(b.remaining, '0') > 0)
        .map((b) => ({ id: b.id, label: [b.number || __('Numarasız'), dateText(b.date), b.posted ? '' : __('taslak'), __('kalan {remaining} TL', { remaining: amountText(b.remaining) })].filter(Boolean).join(' · '), remaining: b.remaining }))
    },
  }
  const work: QueryHandlerRegistration<{ invoiceId: string }, readonly InvoiceWorkDto[]> = {
    query: GetInvoiceWork,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const { r, values } = readId(input, 'invoiceId')
      r.done()
      return { invoiceId: values.invoiceId! }
    },
    async handle({ invoiceId }, ctx) {
      const trips = await Promise.all(
        (await t.tripBills.find({ invoice_id: invoiceId }, { orderBy: [['created_at', 'asc']] })).map(async (b): Promise<InvoiceWorkDto> => {
          const trip = (await t.trips.findOne({ id: b.trip_id }))!
          const carrier = trip.carrier_id ? await t.carriers.findOne({ id: trip.carrier_id }) : undefined
          return { kind: 'trip', id: trip.id, number: trip.number, detail: [trip.plate, carrier?.name].filter(Boolean).join(' · '), agreed: trip.purchase_amount === null ? null : agreedOf(trip), amount: b.amount }
        })
      )
      const orders = (await ctx.can('logistics.order.read')) ? await t.orders.find({ invoice_id: invoiceId }) : []
      const partner = orders[0] ? await s.partnerName(orders[0].customer_id) : ''
      return [...trips, ...orders.map((o): InvoiceWorkDto => ({ kind: 'order', id: o.id, number: o.number, detail: [partner, `${o.load_place} - ${o.unload_place}`].filter(Boolean).join(' · '), agreed: o.sale_amount, amount: invoicedAmount(o) }))]
    },
  }
  return [choices, work]
}
