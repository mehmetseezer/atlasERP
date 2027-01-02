/** stock sözleşmeleri (isteğe bağlı bağımlılık). Komut, çağıranın transaction'ına katılır: depo kaydı açılamazsa iş de değişmez. */
import { AuthorizationError, __ } from '@atlas/kernel'
import { withInputLabels } from '@atlas/sdk'
import { CancelTransferBySource, CreateDeliveryOrder, CreateReceiptOrder, ListStockProducts, ListTransfersBySource, ListWarehouses, RescheduleTransferBySource } from '@atlas/addon-stock/contracts'
import type { DepotService } from '../../application/deps.ts'
import { invalid } from '../../application/rules.ts'
import type { Buses } from './services.ts'

const SOURCE = 'logistics.order'

async function explained<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    throw new AuthorizationError(__('Bu işin depoda kaydı var: bunun için rolünüzde "Satış ve satın alma belgesinden sevk/kabul emri ve rezervasyon iste" (stock.order.request) izni de olmalı.'), { cause: error })
  }
}

async function visible<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return undefined
    throw error
  }
}

export const depotService = (bus: () => Buses, installed: () => boolean): DepotService => ({
  ready: installed,
  async open(o) {
    const body = {
      source: { type: SOURCE, id: o.orderId, no: o.orderNo },
      warehouseId: o.warehouseId,
      partnerId: o.partnerId,
      ...(o.ownerId ? { ownerId: o.ownerId } : {}),
      ...(o.plate ? { vehiclePlate: o.plate } : {}),
      ...(o.driverName ? { driverName: o.driverName } : {}),
      date: o.date,
      // İptal edilmiş eski emir sayılmaz; yalnızca açık emir varsa o döner.
      remainder: true,
      lines: o.goods.map((g, i) => ({ sourceLineId: String(i + 1), variantId: g.variantId, qty: g.qty })),
    }
    const { transfer } = await explained(() =>
      withInputLabels({ warehouseId: __('Depo'), lines: __('Mallar') }, () =>
        o.direction === 'in' ? bus().commands.dispatch(CreateReceiptOrder, body) : bus().commands.dispatch(CreateDeliveryOrder, { ...body, ...(o.deliveryAddress ? { deliveryAddress: o.deliveryAddress } : {}) })
      )
    )
    if (!transfer) throw invalid('goods', __('stokta izlenen bir ürün seçin'))
    return { id: transfer.id, number: transfer.number }
  },
  async update(o) {
    await explained(() =>
      bus().commands.dispatch(RescheduleTransferBySource, { source: { type: SOURCE, id: o.orderId }, date: o.date, vehiclePlate: o.plate, driverName: o.driverName, deliveryAddress: o.deliveryAddress })
    )
  },
  async close(orderId) {
    const { completed } = await explained(() => bus().commands.dispatch(CancelTransferBySource, { source: { type: SOURCE, id: orderId } }))
    return { completed: completed > 0 }
  },
  async choices() {
    const [warehouses, products] = await Promise.all([visible(() => bus().queries.ask(ListWarehouses, { activeOnly: true })), visible(() => bus().queries.ask(ListStockProducts, {}))])
    if (!warehouses || !products) return null
    return {
      warehouses: warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` })),
      products: products.map((p) => ({ value: p.variantId, label: `${p.code} · ${p.name} (${p.uomCode})` })),
    }
  },
  async records(orderId) {
    const rows = (await visible(() => bus().queries.ask(ListTransfersBySource, { type: SOURCE, id: orderId }))) ?? []
    return rows.map((x) => ({
      id: x.id,
      number: x.number,
      type: x.type === 'receipt' || x.type === 'return_in' ? 'in' : 'out',
      status: x.status,
      date: x.scheduledDate,
      doneDate: x.doneDate,
      lines: x.lines.map((l) => ({ name: `${l.variantCode} · ${l.variantName}`, qty: l.qtyDemand, qtyDone: l.qtyDone, uomCode: l.uomCode })),
    }))
  },
})
