/** Bakım kurallarının başka modüllerden okuduğu bilgiler ve verdiği işler. stock, manufacturing ve assets isteğe bağlıdır. */
import { AuthorizationError, ValidationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { ListAssets } from '@atlas/addon-assets/contracts'
import { ListColleagues } from '@atlas/addon-base/contracts'
import { DownWorkcenter, GetWorkcenter, ListWorkcenters, MaintainWorkcenter, UpdateWorkcenter, UpWorkcenter } from '@atlas/addon-manufacturing/contracts'
import { ListVariants } from '@atlas/addon-product/contracts'
import { ConsumeMaterials, ListWarehouses, ReceiveProduction } from '@atlas/addon-stock/contracts'
import type { MaintenanceServices, OrderRef, PartStock, Workcenters } from '../../application/deps.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
  ready(module: 'stock' | 'manufacturing' | 'assets'): boolean
}

const label = (d: { readonly id: string; readonly code: string; readonly name: string }) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })
const sourceOf = (order: OrderRef) => ({ type: 'maintenance.work-order', id: order.id, no: order.number })

/** Stokun satır hataları iş emri ekranında karşılık bulmaz; metinleri mesaj olarak gösterilir. */
async function asked<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError)
      throw new AuthorizationError(__('Parça stoktan düşer; rolünüzde stok çıkışı (stock.production.post) ve şirket okuma (base.company.read) izinleri de olmalı. {message}', { message: error.message }), { cause: error })
    if (error instanceof ValidationError && error.issues.length) throw new ValidationError(error.issues.map((i) => i.message).join(' '), [])
    throw error
  }
}

const partStock = (bus: () => Buses): PartStock => ({
  products: async () => (await bus().queries.ask(ListVariants, {})).map(label),
  warehouses: async () => (await bus().queries.ask(ListWarehouses, { activeOnly: true })).map(label),
  issue: (order, { partId, ...line }) =>
    asked(async () => {
      const done = await bus().commands.dispatch(ConsumeMaterials, {
        source: sourceOf(order),
        warehouseId: line.warehouseId,
        date: line.date,
        lines: [{ sourceLineId: partId, variantId: line.variantId, qty: line.qty }],
      })
      return { transferNo: done.transferNo ?? '', value: done.lines[0]?.value ?? '0.00' }
    }),
  takeBack: (order, { partId, lot, ...line }) =>
    asked(() => bus().commands.dispatch(ReceiveProduction, { ...line, source: sourceOf(order), sourceLineId: partId, ...(lot ? { lots: [{ code: lot, qty: line.qty }] } : {}) })),
})

const workcenters = (bus: () => Buses): Workcenters => ({
  list: async () => (await bus().queries.ask(ListWorkcenters, {})).filter((d) => d.status !== 'closed').map(label),
  async state(id) {
    const { status } = await bus().queries.ask(GetWorkcenter, { id })
    return status === 'closed' ? null : status
  },
  async move(id, to, reason) {
    const { commands, queries } = bus()
    let current = await queries.ask(GetWorkcenter, { id })
    if (to === 'down') {
      // İş merkezi nedeni kayıttan okur; "Arızalı işaretle" düğmesi neden boşken çalışmaz.
      const { supplierId, leadDays, ...values } = current
      current = await commands.dispatch(UpdateWorkcenter, { ...values, ...(supplierId ? { supplierId } : {}), ...(leadDays === null ? {} : { leadDays }), downReason: reason || 'Bakım: ekipman arızalı' })
    }
    await commands.dispatch({ active: UpWorkcenter, down: DownWorkcenter, maintenance: MaintainWorkcenter }[to], { id, version: current.version })
  },
})

export const maintenanceServices = (bus: () => Buses): MaintenanceServices => ({
  stock: () => (bus().ready('stock') ? partStock(bus) : undefined),
  workcenters: () => (bus().ready('manufacturing') ? workcenters(bus) : undefined),
  assets: () => (bus().ready('assets') ? { list: async () => (await bus().queries.ask(ListAssets, {})).map(label) } : undefined),
  colleagues: async () => new Map((await bus().queries.ask(ListColleagues, {})).map((u) => [u.id, u.name])),
})
