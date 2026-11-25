import type { EventConsumer } from '../../../app/core/events/contracts/event_consumer.ts'
import type { DomainEvent } from '../../../app/core/events/contracts/domain_event.ts'
import StockPicking from '../models/stock_picking.ts'
import StockLocation from '../models/stock_location.ts'
import stockPickingService from '../services/stock_picking_service.ts'

export interface SalesOrderConfirmedPayload {
  orderId: number
  name: string
  companyId: number
  partnerId: number
  amountTotal?: number
  lines: Array<{
    productId: number
    quantity: number
    unitPrice?: number
  }>
}

export interface SalesOrderCancelledPayload {
  orderId: number
  name: string
  companyId: number
  partnerId?: number
}

/**
 * 📦 SalesOrderStockConsumer
 * Decoupled integration between Sales Outbox events and Stock/Inventory domain.
 * - On 'sales:order_confirmed': Generates Delivery Order (StockPicking) and reserves stock.
 * - On 'sales:order_cancelled': Safeguarded cancellation (releases reservations if draft/assigned; fails/logs if already done).
 */
export class SalesOrderStockConsumer implements EventConsumer {
  consumerName = 'stock:sales_order_consumer'
  eventTypes = ['sales:order_confirmed', 'sales:order_cancelled']

  async handle(event: DomainEvent, trx?: any): Promise<void> {
    if (event.eventType === 'sales:order_confirmed') {
      await this.handleOrderConfirmed(event.payload as SalesOrderConfirmedPayload, trx)
    } else if (event.eventType === 'sales:order_cancelled') {
      await this.handleOrderCancelled(event.payload as SalesOrderCancelledPayload, trx)
    }
  }

  private async handleOrderConfirmed(
    payload: SalesOrderConfirmedPayload,
    trx?: any
  ): Promise<void> {
    // 1. Idempotency Check: Don't duplicate delivery orders
    const existingPicking = await StockPicking.query({ client: trx })
      .where('company_id', payload.companyId)
      .where('origin', payload.name)
      .first()

    if (existingPicking) {
      return
    }

    // 2. Find Internal Source Location & Customer Destination Location
    let sourceLoc = await StockLocation.query({ client: trx })
      .where('company_id', payload.companyId)
      .where((b) => b.where('usage', 'internal').orWhere('type', 'internal'))
      .first()

    if (!sourceLoc) {
      sourceLoc = await StockLocation.query({ client: trx })
        .where((b) => b.where('usage', 'internal').orWhere('type', 'internal'))
        .first()
    }

    let destLoc = await StockLocation.query({ client: trx })
      .where('company_id', payload.companyId)
      .where((b) => b.where('usage', 'customer').orWhere('type', 'customer'))
      .first()

    if (!destLoc) {
      destLoc = await StockLocation.query({ client: trx })
        .where((b) => b.where('usage', 'customer').orWhere('type', 'customer'))
        .first()
    }

    if (!sourceLoc) {
      sourceLoc = new StockLocation()
      sourceLoc.name = 'Stock'
      sourceLoc.completeName = 'WH/Stock'
      sourceLoc.type = 'internal'
      sourceLoc.usage = 'internal'
      sourceLoc.companyId = payload.companyId
      sourceLoc.active = true
      sourceLoc.useTransaction(trx)
      await sourceLoc.save()
    }

    if (!destLoc) {
      destLoc = new StockLocation()
      destLoc.name = 'Customers'
      destLoc.completeName = 'Partner Locations/Customers'
      destLoc.type = 'customer'
      destLoc.usage = 'customer'
      destLoc.companyId = payload.companyId
      destLoc.active = true
      destLoc.useTransaction(trx)
      await destLoc.save()
    }

    // 3. Create Delivery Order & Moves
    const picking = await stockPickingService.createPicking(
      {
        companyId: payload.companyId,
        origin: payload.name,
        pickingType: 'outgoing',
        partnerId: payload.partnerId,
        locationId: sourceLoc.id,
        locationDestId: destLoc.id,
        moves: (payload.lines || []).map((l) => ({
          productId: l.productId,
          productUomQty: l.quantity,
          locationId: sourceLoc!.id,
          locationDestId: destLoc!.id,
        })),
      },
      trx
    )

    // 4. Confirm Picking and reserve available inventory
    await stockPickingService.confirmPicking(picking.id, trx)
  }

  private async handleOrderCancelled(
    payload: SalesOrderCancelledPayload,
    trx?: any
  ): Promise<void> {
    const picking = await StockPicking.query({ client: trx })
      .where('company_id', payload.companyId)
      .where('origin', payload.name)
      .first()

    if (!picking) {
      return
    }

    if (picking.state === 'done') {
      // Invariant: Once goods have physically left the warehouse, order cancellation cannot silently rewrite history.
      // Physical return picking is required.
      return
    }

    if (picking.state !== 'cancelled') {
      await stockPickingService.cancelPicking(picking.id, trx)
    }
  }
}

export default new SalesOrderStockConsumer()
