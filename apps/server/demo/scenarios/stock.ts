/** Stok: mağazaya sevk, sayım, stok uyarıları ve ikmal önerileri. */
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import type { Line } from '../trade.ts'

/** Merkez depodan mağazaya iç transfer */
async function toStore({ w, catalog }: Demo, lines: readonly Line[], validate = true) {
  const locations = await w.ask(stock.ListLocations, {})
  const target = locations.find((l) => l.warehouseId === catalog.warehouses.store && l.usage === 'internal')!
  const t = await w.run(stock.CreateTransfer, { type: 'internal', warehouseId: catalog.warehouses.main, toLocationId: target.id, scheduledDate: w.day(w.time.nowOffset), notes: 'Mağaza ikmali', lines: lines.map(([key, qty]) => ({ variantId: catalog.variants[key], qty: String(qty) })) }, 'depo')
  await w.run(stock.ConfirmTransfer, { id: t.id }, 'depo')
  if (validate) await w.run(stock.ValidateTransfer, { id: t.id }, 'depo')
}

export async function storeSupply(d: Demo): Promise<void> {
  await d.w.at(-34)
  await toStore(d, [['masa', 6], ['koltukSiyah', 10], ['lamba', 30], ['organizer', 60], ['keson', 5]])
  await d.w.at(-16)
  await toStore(d, [['lamba', 12], ['organizer', 40], ['koltukSiyah', 5]])
  await d.w.at(0, '08:20')
  await toStore(d, [['organizer', 25], ['lamba', 6]], false)
}

/** Dönemsel sayım: bir üründe eksik, birinde fazla; ikinci sayım planlıdır */
export async function stockCounts({ w, catalog: { variants: v, warehouses } }: Demo): Promise<void> {
  await w.at(-29, '18:00')
  const products = [v.lamba, v.organizer, v.vida, v.ayak]
  const plan = await w.run(stock.CreateCount, { warehouseId: warehouses.main, type: 'product', variantIds: products, countDate: w.day(-29), notes: 'Ay sonu sayımı' }, 'depo')
  const started = await w.run(stock.StartCount, { id: plan.id }, 'depo')
  await w.run(stock.SaveCountEntries, {
    id: plan.id,
    entries: started.lines.map((l) => ({ lineId: l.id, qtyCounted: String(Number(l.qtyExpected) + (l.variantId === v.lamba ? -1 : l.variantId === v.vida ? 3 : 0)) })),
  }, 'depo')
  await w.run(stock.ReviewCount, { id: plan.id }, 'depo')
  await w.run(stock.ValidateCount, { id: plan.id }, 'yonetici')
  await w.at(0, '08:30')
  // Başlatılınca sayılan ürünler kilitlenir; kasanın çalışabilmesi için planlı bırakılır
  await w.run(stock.CreateCount, { warehouseId: warehouses.store, type: 'cycle', countDate: w.day(), notes: 'Mağaza rafı döngü sayımı' }, 'depo')
}

/** Günlük depo işleri: ikmal önerisi ve uyarılar */
export async function replenishment({ w }: Demo): Promise<void> {
  await w.at(0, '07:45')
  await w.run(stock.RunReplenishment, {}, 'depo')
  await w.run(stock.SendStockAlerts, {})
}
