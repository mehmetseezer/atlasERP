/** Müşteriye satış ve nakliyeciden alış faturası taslakları; faturayı finance açar, kayıt kimliğini saklar. */
import { ConflictError, ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, sumDecimals, ID, InputReader, localDate, type CommandHandlerRegistration } from '@atlas/sdk'
import { CreateTripBill, type TripLineKind } from '../contracts/index.ts'
import { exceedsLimit } from '../domain/profit.ts'
import { chargesOf, invoicedAmount } from './charges.ts'
import type { InvoiceDraftLine, LogisticsDeps } from './deps.ts'
import type { OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'
import { findTripLines } from './trip-line.ts'
import type { TripRow } from './trip.ts'
import { addTripBill, requireUnbilled } from './trip-bills.ts'

/** Sınırı aşan faturada tevkifat kodu, aşmayanda boş metin */
async function withholding({ t, s }: LogisticsDeps, wanted: boolean, net: string, date: string): Promise<{ vatRate: number; withholdingCode: string }> {
  const { vatRate, withholdingCode } = await loadSettings(t.settings)
  const applies = wanted && withholdingCode !== '' && vatRate > 0 && exceedsLimit(net, vatRate, await s.withholdingLimit(date))
  return { vatRate, withholdingCode: applies ? withholdingCode : '' }
}

/** Teslim edilmiş ama imzalı irsaliyesi dönmemiş ana iş ya da tek parça iş */
export const podMissing = (o: OrderRow) => !o.parent_id && o.status === 'delivered' && !o.pod_on

const routeOf = (o: OrderRow) => sourceText('Taşıma: {from} - {to}, {cargo}', { from: o.load_place, to: o.unload_place, cargo: o.cargo })
const CHARGES = {
  waiting: (x: Record<string, string>) => sourceText('Bekleme ücreti{note} ({number})', x),
  handling: (x: Record<string, string>) => sourceText('Hamaliye{note} ({number})', x),
  extra_stop: (x: Record<string, string>) => sourceText('Uğrama ücreti{note} ({number})', x),
  storage: (x: Record<string, string>) => sourceText('Depoda bekleme ücreti{note} ({number})', x),
  cancellation: (x: Record<string, string>) => sourceText('İptal ücreti{note} ({number})', x),
  other: (x: Record<string, string>) => sourceText('Ek ücret{note} ({number})', x),
}

const EXTRAS: Readonly<Record<TripLineKind, (x: Record<string, string>) => string>> = {
  fuel: (x) => sourceText('Yakıt{note}', x),
  toll: (x) => sourceText('Otoyol ve köprü{note}', x),
  allowance: (x) => sourceText('Şoför yevmiyesi{note}', x),
  handling: (x) => sourceText('Hamaliye{note}', x),
  waiting: (x) => sourceText('Bekleme{note}', x),
  other: (x) => sourceText('Ek gider{note}', x),
}

/** İşi taşıyan seferler; ayaklı işte ayaklarınki */
async function tripsOf({ t }: LogisticsDeps, order: OrderRow): Promise<TripRow[]> {
  const ids = order.has_legs ? (await t.orders.find({ parent_id: order.id })).map((l) => l.trip_id) : [order.trip_id]
  return (await Promise.all([...new Set(ids.flatMap((id) => id ?? []))].map((id) => t.trips.findOne({ id })))).flatMap((x) => x ?? [])
}

/**
 * Aynı müşterinin işlerini tek fatura taslağında toplar: her işin navlunu ve her ek ücreti ayrı satırdır. Nakliyeciye
 * devredilen taşımada tevkifatı müşteri değil, şirket uygular; depoda bekleme ve iptal ücreti taşıma hizmeti değildir, tevkifatsızdır.
 */
export async function invoiceOrders(deps: LogisticsDeps, orders: readonly OrderRow[], today: string): Promise<string> {
  const [first] = orders
  for (const o of orders) if (o.status !== 'cancelled' && (!o.sale_amount || compareDecimals(o.sale_amount, '0') <= 0)) throw new ValidationError(__('{number}: fatura için önce müşteriye satış tutarını girin.', { number: o.number }), [])
  const { withholdSale, requirePod } = await loadSettings(deps.t.settings)
  const waiting = requirePod && orders.find(podMissing)
  if (waiting) throw new ConflictError(__('{number}: imzalı irsaliye henüz dönmedi. İrsaliyeyi işin ekranında kaydedin.', { number: waiting.number }))
  const total = sumDecimals(orders.map(invoicedAmount))
  const plates = new Set<string>()
  const lines: InvoiceDraftLine[] = []
  const { vatRate, withholdingCode } = await withholding(deps, withholdSale, total, today)
  for (const o of orders) {
    const trips = await tripsOf(deps, o)
    for (const trip of trips) if (trip.plate) plates.add(trip.plate)
    const code = trips.length && trips.every((x) => x.source === 'own') ? withholdingCode : ''
    const named = orders.length > 1 ? `${o.number}, ${routeOf(o)}` : routeOf(o)
    if (o.status !== 'cancelled') lines.push({ workId: o.id, description: named.slice(0, 200), net: o.sale_amount!, withholdingCode: code })
    for (const c of chargesOf(o)) {
      const description = CHARGES[c.kind]({ note: c.description ? `: ${c.description}` : '', number: o.number }).slice(0, 200)
      lines.push({ workId: o.id, description, net: c.amount, withholdingCode: c.kind === 'storage' || c.kind === 'cancellation' ? '' : code })
    }
  }
  const refs = orders.flatMap((o) => o.customer_ref || [])
  return deps.s.draftInvoice('sale', {
    source: { type: 'logistics.order', id: first!.id },
    // İptal edilen faturanın yerine yenisi açılabilsin diye sürüm de anahtardadır.
    idempotencyKey: `logistics.order:${first!.id}:${first!.version}`,
    partnerId: first!.customer_id,
    date: today,
    vatRate,
    lines,
    notes: [
      orders.length > 1 ? sourceText('Taşıma işleri: {list}', { list: orders.map((o) => o.number).join(', ') }) : sourceText('Taşıma işi: {number}', { number: first!.number }),
      plates.size ? sourceText('Araç: {plate}', { plate: [...plates].join(', ') }) : '',
      refs.length ? sourceText('Referans: {ref}', { ref: refs.join(', ') }) : '',
    ].filter(Boolean).join('. ').slice(0, 1000),
  })
}

export function billingCommandHandlers(deps: LogisticsDeps) {
  const { t, s } = deps
  const create: CommandHandlerRegistration<{ id: string; version: number }, { billId: string }> = {
    command: CreateTripBill,
    access: { permission: 'logistics.trip.bill' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle({ id, version }, ctx) {
      const trip = await requireUnbilled(deps, id)
      if (!trip.purchase_amount || compareDecimals(trip.purchase_amount, '0') <= 0) throw new ValidationError(__('Fatura için önce nakliyeciyle anlaşılan tutarı girin.'), [])
      const carrier = (await t.carriers.findOne({ id: trip.carrier_id! }))!
      const orders = await t.orders.find({ trip_id: id }, { orderBy: [['number', 'asc']] })
      const today = localDate(ctx.now())
      const { withholdPurchase } = await loadSettings(t.settings)
      const extras = (await findTripLines(t.tripLines, id)).filter((l) => l.paidBy === 'carrier' && compareDecimals(l.amount, '0') > 0)
      const net = sumDecimals([trip.purchase_amount, trip.carrier_extra])
      const { vatRate, withholdingCode } = await withholding(deps, withholdPurchase, net, today)
      const freight = [sourceText('Navlun: {number}', { number: trip.number }), trip.plate, orders[0] ? `${orders[0].load_place} - ${orders[0].unload_place}` : ''].filter(Boolean).join(', ').slice(0, 200)
      const billId = await s.draftInvoice('purchase', {
        source: { type: 'logistics.trip', id },
        idempotencyKey: `logistics.trip:${id}:${trip.version}`,
        partnerId: carrier.partner_id,
        date: today,
        vatRate,
        lines: [
          { workId: id, description: freight, net: trip.purchase_amount, withholdingCode },
          ...extras.map((l) => ({ workId: id, description: EXTRAS[l.kind]({ note: l.description ? `: ${l.description}` : '' }).slice(0, 200), net: l.amount, withholdingCode })),
        ],
        notes: sourceText('Taşınan işler: {list}', { list: orders.map((o) => o.number).join(', ') }),
      })
      await addTripBill(deps, ctx, { trip_id: id, invoice_id: billId, kind: 'purchase', state: 'draft', number: '', amount: net, linked: 0 })
      await t.trips.updateVersioned({ id }, version, { bill_id: billId, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('logistics.trip', id)
      return { billId }
    },
  }
  return [create]
}
