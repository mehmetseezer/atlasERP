/**
 * sales opsiyonel bağımlılığı (kabul 4): onaylanan siparişin hizmet satırları projeye dönüşür; siparişten açılan
 * projenin geliri siparişin faturalanan satırlarından okunur.
 */
import { AuthorizationError, Money, Quantity } from '@atlas/kernel'
import type { QueryBus, SubscriberRegistry } from '@atlas/sdk'
import { GetProduct } from '@atlas/addon-product/contracts'
import { GetSalesOrder, ListSalesOrders, OrderConfirmedV1, parseOrderConfirmedV1, type OrderLineDto } from '@atlas/addon-sales/contracts'
import { CreateProjectFromOrder } from '../../application/order-project.ts'
import type { OrderRevenue } from '../../application/profitability.ts'

const SCALE = 4
const qty = (value: string) => Quantity.parse(value, 'C62', SCALE).value

async function serviceLines(bus: QueryBus, lines: readonly OrderLineDto[]): Promise<OrderLineDto[]> {
  const found: OrderLineDto[] = []
  for (const line of lines) if (line.variantId && (await bus.ask(GetProduct, { variantId: line.variantId })).type === 'service') found.push(line)
  return found
}
const total = (values: readonly Money[], currency: string) => values.reduce((sum, v) => sum.add(v), Money.zero(currency)).toDecimalString()

export const orderRevenue = (bus: () => QueryBus, available: () => boolean): OrderRevenue => async (orderNos) => {
  const revenue = new Map<string, string>()
  if (!orderNos.length || !available()) return revenue
  try {
    const orders = (await bus().ask(ListSalesOrders, {})).filter((o) => orderNos.includes(o.number))
    for (const o of orders) {
      const lines = await serviceLines(bus(), (await bus().ask(GetSalesOrder, { id: o.id })).lines)
      const invoiced = lines.filter((l) => qty(l.qty) > 0).map((l) => Money.parse(l.subtotal, o.currencyCode).multiply({ numerator: qty(l.qtyInvoiced), denominator: qty(l.qty) }))
      revenue.set(o.number, total(invoiced, o.currencyCode))
    }
    return revenue
  } catch (error) {
    if (error instanceof AuthorizationError) return new Map()
    throw error
  }
}

export function registerSalesEvents(subscribe: SubscriberRegistry, bus: () => QueryBus): void {
  subscribe.register({
    name: 'project.order-confirmed',
    event: OrderConfirmedV1,
    async handle({ payload, actorId }, ctx) {
      const e = parseOrderConfirmedV1(payload)
      const order = await bus().ask(GetSalesOrder, { id: e.orderId })
      const lines = await serviceLines(bus(), order.lines)
      // Sipariş onay akışından sistem kimliğiyle onaylanmış olabilir; sistem proje yöneticisi olmaz.
      const managerUserId = order.salesRepUserId ?? (actorId === 'system' ? null : actorId)
      if (!lines.length || !managerUserId) return
      await ctx.commands.dispatch(CreateProjectFromOrder, {
        orderNo: order.number,
        customerId: order.customerId,
        customerName: order.customerName,
        currencyCode: order.currencyCode,
        amount: total(lines.map((l) => Money.parse(l.subtotal, order.currencyCode)), order.currencyCode),
        services: lines.map((l) => l.description),
        managerUserId,
      })
    },
  })
}
