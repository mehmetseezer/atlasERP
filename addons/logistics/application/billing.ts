/** Müşteriye satış ve nakliyeciden alış faturası taslakları; faturayı finance açar, kayıt kimliğini saklar. */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, ID, InputReader, localDate, type CommandHandlerRegistration } from '@atlas/sdk'
import { CreateTripBill } from '../contracts/index.ts'
import { exceedsLimit } from '../domain/profit.ts'
import type { LogisticsDeps } from './deps.ts'
import type { OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'

/** Sınırı aşan faturada tevkifat kodu, aşmayanda boş metin */
async function withholding({ t, s }: LogisticsDeps, wanted: boolean, net: string, date: string): Promise<{ vatRate: number; withholdingCode: string }> {
  const { vatRate, withholdingCode } = await loadSettings(t.settings)
  const applies = wanted && withholdingCode !== '' && vatRate > 0 && exceedsLimit(net, vatRate, await s.withholdingLimit(date))
  return { vatRate, withholdingCode: applies ? withholdingCode : '' }
}

/** Teslim edilen işin müşteri faturası. Nakliyeciye devredilen taşımada tevkifatı müşteri değil, şirket uygular. */
export async function invoiceOrder(deps: LogisticsDeps, order: OrderRow, today: string): Promise<string> {
  if (!order.sale_amount || compareDecimals(order.sale_amount, '0') <= 0) throw new ValidationError(__('Fatura için önce müşteriye satış tutarını girin.'), [])
  const trip = order.trip_id ? await deps.t.trips.findOne({ id: order.trip_id }) : undefined
  const { withholdSale } = await loadSettings(deps.t.settings)
  return deps.s.draftInvoice('sale', {
    source: { type: 'logistics.order', id: order.id },
    // İptal edilen faturanın yerine yenisi açılabilsin diye sürüm de anahtardadır.
    idempotencyKey: `logistics.order:${order.id}:${order.version}`,
    partnerId: order.customer_id,
    date: today,
    description: sourceText('Taşıma: {from} - {to}, {cargo}', { from: order.load_place, to: order.unload_place, cargo: order.cargo }).slice(0, 200),
    net: order.sale_amount,
    ...(await withholding(deps, withholdSale && trip?.source === 'own', order.sale_amount, today)),
    notes: [sourceText('Taşıma işi: {number}', { number: order.number }), trip?.plate ? sourceText('Araç: {plate}', { plate: trip.plate }) : '', order.customer_ref ? sourceText('Referans: {ref}', { ref: order.customer_ref }) : ''].filter(Boolean).join('. '),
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
      const trip = await t.trips.lockForUpdate({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (trip.source !== 'carrier') throw new ConflictError(__('Kendi aracımızla yapılan seferde nakliyeci faturası olmaz.'))
      if (trip.status === 'cancelled') throw new ConflictError(__('İptal edilen seferin faturası açılmaz.'))
      if (trip.bill_id && (await s.invoiceExists('purchase', trip.bill_id))) throw new ConflictError(__('Bu seferin nakliyeci faturası zaten var.'))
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
      await t.trips.updateVersioned({ id }, version, { bill_id: billId, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('logistics.trip', id)
      return { billId }
    },
  }
  return [create]
}
