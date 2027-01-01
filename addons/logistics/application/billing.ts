/** Müşteriye satış ve nakliyeciden alış faturası taslakları; faturayı finance açar, kayıt kimliğini saklar. */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, ID, InputReader, localDate, type CommandHandlerRegistration } from '@atlas/sdk'
import { CreateTripBill } from '../contracts/index.ts'
import { exceedsLimit } from '../domain/profit.ts'
import type { LogisticsDeps } from './deps.ts'
import type { OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'
import { addTripBill, requireUnbilled } from './trip-bills.ts'

/** Sınırı aşan faturada tevkifat kodu, aşmayanda boş metin */
async function withholding({ t, s }: LogisticsDeps, wanted: boolean, net: string, date: string): Promise<{ vatRate: number; withholdingCode: string }> {
  const { vatRate, withholdingCode } = await loadSettings(t.settings)
  const applies = wanted && withholdingCode !== '' && vatRate > 0 && exceedsLimit(net, vatRate, await s.withholdingLimit(date))
  return { vatRate, withholdingCode: applies ? withholdingCode : '' }
}

/** Teslim edilen işin müşteri faturası. Nakliyeciye devredilen taşımada tevkifatı müşteri değil, şirket uygular. */
export async function invoiceOrder(deps: LogisticsDeps, order: OrderRow, today: string): Promise<string> {
  if (!order.sale_amount || compareDecimals(order.sale_amount, '0') <= 0) throw new ValidationError(__('Fatura için önce müşteriye satış tutarını girin.'), [])
  const legs = order.has_legs ? await deps.t.orders.find({ parent_id: order.id }) : []
  const trips = await Promise.all(legs.flatMap((l) => (l.trip_id ? [deps.t.trips.findOne({ id: l.trip_id })] : [])))
  const trip = order.trip_id ? await deps.t.trips.findOne({ id: order.trip_id }) : undefined
  const plates = [...new Set((trip ? [trip] : trips).flatMap((x) => x?.plate || []))].join(', ')
  const { withholdSale } = await loadSettings(deps.t.settings)
  return deps.s.draftInvoice('sale', {
    source: { type: 'logistics.order', id: order.id },
    // İptal edilen faturanın yerine yenisi açılabilsin diye sürüm de anahtardadır.
    idempotencyKey: `logistics.order:${order.id}:${order.version}`,
    partnerId: order.customer_id,
    date: today,
    description: sourceText('Taşıma: {from} - {to}, {cargo}', { from: order.load_place, to: order.unload_place, cargo: order.cargo }).slice(0, 200),
    net: order.sale_amount,
    ...(await withholding(deps, withholdSale && (trip ? [trip] : trips).every((x) => x?.source === 'own'), order.sale_amount, today)),
    notes: [sourceText('Taşıma işi: {number}', { number: order.number }), plates ? sourceText('Araç: {plate}', { plate: plates }) : '', order.customer_ref ? sourceText('Referans: {ref}', { ref: order.customer_ref }) : ''].filter(Boolean).join('. '),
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
      const billId = await s.draftInvoice('purchase', {
        source: { type: 'logistics.trip', id },
        idempotencyKey: `logistics.trip:${id}:${trip.version}`,
        partnerId: carrier.partner_id,
        date: today,
        description: [sourceText('Navlun: {number}', { number: trip.number }), trip.plate, orders[0] ? `${orders[0].load_place} - ${orders[0].unload_place}` : ''].filter(Boolean).join(', ').slice(0, 200),
        net: trip.purchase_amount,
        ...(await withholding(deps, withholdPurchase, trip.purchase_amount, today)),
        notes: sourceText('Taşınan işler: {list}', { list: orders.map((o) => o.number).join(', ') }),
      })
      await addTripBill(deps, ctx, { trip_id: id, invoice_id: billId, kind: 'purchase', state: 'draft', number: '', amount: trip.purchase_amount, linked: 0 })
      await t.trips.updateVersioned({ id }, version, { bill_id: billId, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('logistics.trip', id)
      return { billId }
    },
  }
  return [create]
}
