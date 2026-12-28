/** Üretim: reçete ve rotadan bitmiş mamule; süren, fasonda bekleyen, malzemesi eksik ve taslak iş emirleri. */
import * as manufacturing from '@atlas/addon-manufacturing/contracts'
import * as purchase from '@atlas/addon-purchase/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import type { ProductKey } from '../setup/catalog.ts'
import { ship } from '../trade.ts'
import { inspect } from './quality.ts'

type Center = 'KES' | 'BNT' | 'MON' | 'BOY'

export async function manufacturingSetup({ w, partners, catalog: { variants: v, warehouses } }: Demo): Promise<void> {
  await w.at(-120)
  const settings = await w.ask(manufacturing.GetManufacturingSettings, {})
  await w.run(manufacturing.UpdateManufacturingSettings, { ...settings, consumption: 'backflush', overheadRate: '12', overTolerance: '5', mrpHorizonDays: 90, shopfloorSignIn: 'badge' })

  const centers = {} as Record<Center, string>
  for (const [code, name, costPerHour, more] of [
    ['KES', 'Panel ebatlama', '850', {}],
    ['BNT', 'Kenar bantlama', '620', {}],
    ['MON', 'Montaj hattı', '480', {}],
    ['BOY', 'Fason elektrostatik boya', '0', { supplierId: partners.boya, leadDays: 4 }],
  ] as const)
    centers[code] = (await w.run(manufacturing.CreateWorkcenter, { code, name, capacityHours: '8', efficiency: '90', costPerHour, ...more })).id
  for (const [code, name, badge] of [['OP-01', 'Murat Koç', '1001'], ['OP-02', 'Sibel Arı', '1002'], ['OP-03', 'İsmail Taş', '1003']] as const) await w.run(manufacturing.CreateOperator, { code, name, badge, active: true })

  type Step = readonly [name: string, center: Center, setup: number, run: number, qualityCheck?: boolean]
  type Material = readonly [ProductKey, qty: string, operationNo: number, scrap?: string]
  const recipe = async (key: ProductKey, code: string, name: string, steps: readonly Step[], materials: readonly Material[]) => {
    const routing = await w.run(manufacturing.CreateRouting, {
      code: `R-${code}`, name, active: true,
      lines: steps.map(([step, center, setup, run, qualityCheck]) => ({ name: step, workcenterId: centers[center], setupMinutes: String(setup), runMinutes: String(run), qualityCheck: qualityCheck ?? false, ...(center === 'BOY' ? { serviceVariantId: v.boya } : {}) })),
    })
    const bom = await w.run(manufacturing.CreateBom, {
      code: `RC-${code}`, variantId: v[key], revision: 'A', kind: 'normal', qty: '1', isDefault: true, routingId: routing.id, validFrom: w.day(-120),
      lines: materials.map(([material, qty, operationNo, scrapPercent]) => ({ variantId: v[material], qty, operationNo, scrapPercent: scrapPercent ?? '0' })),
    })
    await w.act(manufacturing.ActivateBom, bom)
  }
  await recipe('tabla', 'TABLA140', 'Masa tablası', [['Ebatlama', 'KES', 20, 4], ['Kenar bantlama', 'BNT', 15, 5]], [['sunta', '0.4', 1, '3'], ['kenar', '4.2', 2, '5']])
  await recipe('masa', 'MSA140', 'Çalışma masası', [['Montaj', 'MON', 10, 14, true]], [['tabla', '1', 1], ['ayak', '1', 1], ['vida', '1', 1]])
  await recipe('keson', 'KSN3C', 'Üç çekmeceli keson', [['Ebatlama', 'KES', 20, 6], ['Kenar bantlama', 'BNT', 15, 8], ['Montaj', 'MON', 10, 22, true]], [['sunta', '0.6', 1, '3'], ['kenar', '7', 2, '5'], ['ray', '3', 3], ['vida', '1', 3]])
  await recipe('dolap', 'DLP2K', 'Evrak dolabı', [['Ebatlama', 'KES', 25, 11], ['Kenar bantlama', 'BNT', 15, 14], ['Montaj', 'MON', 10, 30, true]], [['sunta', '1.4', 1, '3'], ['kenar', '12', 2, '5'], ['vida', '2', 3]])
  await recipe('toplanti', 'TOP240', 'Toplantı masası', [['Ebatlama', 'KES', 25, 12], ['Ayak boyama', 'BOY', 0, 0], ['Montaj', 'MON', 15, 35, true]], [['sunta', '1.6', 1, '3'], ['ayak', '2', 2], ['vida', '3', 3]])

  await w.run(manufacturing.CreatePlanningRule, { variantId: v.masa, warehouseId: warehouses.main, procurement: 'produce', method: 'min_max', minQty: '12', maxQty: '40', safetyStock: '8', maxStock: '60', active: true })
  await w.run(manufacturing.CreatePlanningRule, { variantId: v.tabla, procurement: 'produce', method: 'lot_for_lot', leadDays: 3, active: true })
  await w.run(manufacturing.CreatePlanningRule, { variantId: v.sunta, procurement: 'buy', method: 'fixed', fixedQty: '60', leadDays: 7, active: true })
}

async function release({ w, catalog }: Demo, key: ProductKey, qty: number, from: number, to: number, notes = '') {
  const order = await w.run(manufacturing.CreateWorkOrder, { variantId: catalog.variants[key], qtyPlanned: String(qty), warehouseId: catalog.warehouses.main, plannedStart: w.day(from), plannedEnd: w.day(to), notes }, 'uretim')
  await w.step(manufacturing.ReleaseWorkOrder, manufacturing.GetWorkOrder, order.id, {}, 'uretim')
  return order.id
}

/** Operasyonu başlatır, `hours` sonra bitirir. Atölye ekranındaki iki dokunuşun karşılığıdır. */
async function operate({ w }: Demo, id: string, index: number, offset: number, hours: number, qty?: { done: number; scrap: number }) {
  const { operations } = await w.ask(manufacturing.GetWorkOrderProduction, { id })
  const operationId = operations[index]!.id
  const operator = (await w.ask(manufacturing.ListOperators, {})).find((o) => o.code === `OP-0${(index % 3) + 1}`)!
  await w.at(offset, '08:30')
  await w.step(manufacturing.StartOperation, manufacturing.GetWorkOrder, id, { operationId, operatorId: operator.id }, 'operator')
  await w.at(offset, `${String(8 + hours).padStart(2, '0')}:30`)
  await w.step(manufacturing.FinishOperation, manufacturing.GetWorkOrder, id, { operationId, operatorId: operator.id, ...(qty ? { qtyDone: String(qty.done), qtyScrap: String(qty.scrap) } : {}) }, 'operator')
}

async function complete(d: Demo, id: string) {
  const { w } = d
  await inspect(d, 'manufacturing.work-order', id)
  const order = await w.ask(manufacturing.GetWorkOrder, { id })
  if (order.status === 'in_progress') await w.step(manufacturing.CompleteWorkOrder, manufacturing.GetWorkOrder, id, {}, 'uretim')
}

/** Yarı mamulden mamule: önce tabla, sonra masa */
export async function produceDesks(d: Demo): Promise<void> {
  await d.w.at(-86)
  const tops = await release(d, 'tabla', 60, -86, -84)
  await operate(d, tops, 0, -86, 5)
  await operate(d, tops, 1, -85, 6)
  await report(d, tops, 60)
  await complete(d, tops)
  await d.w.at(-83)
  const desks = await release(d, 'masa', 40, -83, -80, 'Bayi kampanyası için stok üretimi')
  await operate(d, desks, 0, -82, 9, { done: 39, scrap: 1 })
  await report(d, desks, 39, 1)
  await complete(d, desks)
}

async function report({ w }: Demo, id: string, qty: number, scrap = 0) {
  const order = await w.ask(manufacturing.GetWorkOrder, { id })
  if (Number(order.qtyProduced ?? 0) === 0) await w.step(manufacturing.ReportProduction, manufacturing.GetWorkOrder, id, { qty: String(qty), ...(scrap ? { scrap: String(scrap), note: 'Montajda çizilen tabla' } : {}) }, 'operator')
}

export async function producePedestals(d: Demo): Promise<void> {
  await d.w.at(-54)
  const id = await release(d, 'keson', 24, -54, -51)
  await operate(d, id, 0, -54, 3)
  await operate(d, id, 1, -53, 4)
  await operate(d, id, 2, -52, 9)
  await report(d, id, 24)
  await complete(d, id)
}

/** Ayakları dışarıda boyanan toplantı masası: ilk iş döndü, ikincisi fasoncuda */
export async function produceSubcontract(d: Demo): Promise<void> {
  const { w } = d
  const send = async (id: string, offset: number) => {
    await operate(d, id, 0, offset, 3)
    const paint = (await w.ask(manufacturing.GetWorkOrderProduction, { id })).operations[1]!
    await w.step(manufacturing.SendToSubcontractor, manufacturing.GetWorkOrder, id, { operationId: paint.id }, 'uretim')
    const shipments = await w.ask(stock.ListTransfersBySource, { type: 'manufacturing.subcontract', id: paint.id })
    for (const t of shipments) if (t.status !== 'done') await ship(d, t)
    const service = (await w.ask(purchase.ListPurchaseOrders, {})).filter((o) => o.supplierId === d.partners.boya && o.status === 'draft')
    for (const o of service) await w.act(purchase.ConfirmPurchaseOrder, o, {}, 'satinalma')
    return paint.id
  }
  await w.at(-69)
  const first = await release(d, 'toplanti', 6, -69, -60)
  const operationId = await send(first, -68)
  await w.at(-64)
  await w.step(manufacturing.ReceiveFromSubcontractor, manufacturing.GetWorkOrder, first, { operationId, qtyDone: '6' }, 'uretim')
  await operate(d, first, 2, -62, 5)
  await report(d, first, 6)
  await complete(d, first)
  await w.at(-8)
  await send(await release(d, 'toplanti', 8, -8, 3, 'Boya dönüşü bekleniyor'), -7)
}

/** Bugünün atölyesi: süren, bekletilen, malzemesi eksik, taslak; ardından malzeme ihtiyaç planı */
export async function productionToday(d: Demo): Promise<void> {
  const { w, catalog: { variants: v, warehouses } } = d
  await w.at(-10)
  const held = await release(d, 'keson', 8, -10, -5)
  await operate(d, held, 0, -9, 2)
  await w.step(manufacturing.HoldWorkOrder, manufacturing.GetWorkOrder, held, {}, 'uretim')
  await w.at(-3)
  const running = await release(d, 'dolap', 10, -3, 2, 'Akdeniz siparişi için')
  await operate(d, running, 0, -2, 3)
  await w.at(-1, '08:40')
  const banding = (await w.ask(manufacturing.GetWorkOrderProduction, { id: running })).operations[1]!
  await w.step(manufacturing.StartOperation, manufacturing.GetWorkOrder, running, { operationId: banding.id }, 'operator')
  await w.at(-1, '11:00')
  await release(d, 'masa', 60, 0, 6, 'Tabla üretimi bekleniyor')
  await w.run(manufacturing.CreateWorkOrder, { variantId: v.keson, qtyPlanned: '20', warehouseId: warehouses.main, plannedStart: w.day(7), plannedEnd: w.day(11) }, 'uretim')

  const months = [1, 2, 3].map((i) => w.day(i * 30).slice(0, 7))
  await w.run(manufacturing.CreateForecast, { variantId: v.masa, warehouseId: warehouses.main, active: true, notes: 'Geçen yılın aynı dönemi ve bayi beklentisi', lines: [...new Set(months)].map((period, i) => ({ period, qty: String(30 + i * 5) })) }, 'uretim')
  await w.at(0, '07:30')
  await w.run(manufacturing.RunMrp, {}, 'uretim')
}
