/** stock sözleşmeleri: rezervasyon, malzeme çıkışı, mamul girişi ve maliyet. */
import { AuthorizationError, ValidationError } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import {
  AdjustReceiptCost,
  ConsumeMaterials,
  GetMaterialCosts,
  GetPlanningData,
  ListTransfersBySource,
  ReceiveProduction,
  ReleaseReservation,
  ReportShortage,
  RequestReplenishment,
  ReserveStock,
} from '@atlas/addon-stock/contracts'
import type { Stock } from '../../application/ports.ts'

/** Stokun satır hataları iş emri formunda karşılık bulmaz; metinleri mesaj olarak gösterilir. */
async function asked<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError)
      throw new AuthorizationError(
        `Üretim stok hareketi yapar; rolünüzde stok izinleri de olmalı (stock.order.request, stock.production.post). ${error.message}`,
        { cause: error }
      )
    if (error instanceof ValidationError && error.issues.length) throw new ValidationError(error.issues.map((i) => i.message).join(' '), [])
    throw error
  }
}

export const stock = (bus: () => QueryBus, commands: () => CommandBus): Stock => ({
  reserve: (source, warehouseId, lines) =>
    asked(async () => {
      const r = await commands().dispatch(ReserveStock, { source, warehouseId, lines: lines.map((l) => ({ sourceLineId: l.lineId, variantId: l.variantId, qty: l.qty })) })
      return new Map(r.lines.map((l) => [l.sourceLineId, l.reserved]))
    }),
  release: (source) =>
    asked(async () => {
      await commands().dispatch(ReleaseReservation, { source })
    }),
  consume: (source, warehouseId, date, lines) =>
    asked(async () => {
      const r = await commands().dispatch(ConsumeMaterials, {
        source,
        warehouseId,
        date,
        lines: lines.map((l) => ({ sourceLineId: l.lineId, variantId: l.variantId, qty: l.qty })),
      })
      return new Map(r.lines.map((l) => [l.sourceLineId, l.value]))
    }),
  receive: ({ order, lots, ...input }) =>
    asked(async () => {
      const r = await commands().dispatch(ReceiveProduction, { ...input, source: order, sourceLineId: order.id, ...(lots.length ? { lots } : {}) })
      return r.transferNo
    }),
  adjust: (source, unitCost) =>
    asked(async () => {
      await commands().dispatch(AdjustReceiptCost, { source, sourceLineId: source.id, unitCost, reason: `${source.no} gerçekleşen maliyet` })
    }),
  shortage: (source, warehouseId, lines) =>
    asked(async () => {
      await commands().dispatch(ReportShortage, { source, warehouseId, lines })
    }),
  costs: (warehouseId, variantIds) =>
    asked(async () => {
      if (!variantIds.length) return new Map()
      return new Map((await bus().ask(GetMaterialCosts, { warehouseId, variantIds })).map((c) => [c.variantId, c.unitCost]))
    }),
  async planning() {
    try {
      return await bus().ask(GetPlanningData, {})
    } catch (error) {
      if (error instanceof AuthorizationError) throw new AuthorizationError('İhtiyaç planlaması stoku okur; rolünüzde "stock.move.read" izni de olmalı.', { cause: error })
      throw error
    }
  },
  replenish: (source, warehouseId, line) =>
    asked(async () => {
      await commands().dispatch(RequestReplenishment, { source, warehouseId, lines: [line] })
    }),
  async demand(source) {
    const transfers = await bus().ask(ListTransfersBySource, { type: source.type, id: source.id })
    return transfers
      .filter((t) => t.type === 'delivery' && ['draft', 'waiting', 'ready'].includes(t.status))
      .flatMap((t) => t.lines.map((l) => ({ lineId: l.sourceLineId, variantId: l.variantId, warehouseId: t.warehouseId, qty: l.qtyDemand, reserved: l.qtyReserved })))
  },
})
