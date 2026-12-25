/** İhtiyaç planlaması hesabı: parti kuralları, seviye sırası, dondurma, açık belge önerileri ve gecikme. */
import { describe, expect, it } from 'vitest'
import { delayOf, forecastLeft, fromDay, lotSizes, lowLevels, plan, toDay, type Demand, type ItemInput, type ItemPolicy, type LotPolicy, type OpenSupply, type PlanOptions } from '../../domain/mrp.ts'

const q = (n: number) => BigInt(Math.round(n * 1000))
const LOT: LotPolicy = { method: 'lot_for_lot', fixedQty: 0n, periodDays: 0, minQty: 0n, multipleQty: 0n, maxQty: 0n, safetyStock: 0n, maxStock: 0n, step: 1000n }
const sizes = (over: Partial<LotPolicy>, net: number) => lotSizes({ ...LOT, ...over }, q(net)).map((x) => Number(x) / 1000)

describe('parti kuralı', () => {
  it('ihtiyaç kadar; birimin adımına yukarı yuvarlar', () => {
    expect(sizes({}, 12)).toEqual([12])
    expect(sizes({}, 12.4)).toEqual([13])
    expect(sizes({}, 0)).toEqual([])
  })
  it('en az, kat ve en çok miktar', () => {
    expect(sizes({ minQty: q(10) }, 4)).toEqual([10])
    expect(sizes({ multipleQty: q(20) }, 90)).toEqual([100])
    expect(sizes({ maxQty: q(100) }, 450)).toEqual([100, 100, 100, 100, 50])
    expect(sizes({ maxQty: q(90), multipleQty: q(20) }, 170)).toEqual([80, 80, 20])
  })
  it('sabit miktar', () => {
    expect(sizes({ method: 'fixed', fixedQty: q(50) }, 120)).toEqual([50, 50, 50])
    const many = sizes({ method: 'fixed', fixedQty: q(1) }, 1000)
    expect([many.length, many.reduce((a, b) => a + b, 0)]).toEqual([200, 1000])
  })
  it('en az / en çok seviyesi (D365 belgesindeki üç örnek, eldeki 10)', () => {
    const minMax = (min: number, max: number, multiple: number) => sizes({ method: 'min_max', safetyStock: q(min), maxStock: q(max), multipleQty: q(multiple) }, min - 10)
    expect(minMax(15, 22, 0)).toEqual([12])
    expect(minMax(15, 22, 5)).toEqual([10])
    expect(minMax(21, 24, 5)).toEqual([15])
  })
})

it('düşük seviye kodu en derin yerdir; tahminden sipariş ve sevk düşülür', () => {
  const levels = lowLevels([{ parent: 'A', child: 'B' }, { parent: 'B', child: 'C' }, { parent: 'A', child: 'C' }])
  expect([...levels].sort()).toEqual([['A', 0], ['B', 1], ['C', 2]])
  expect(forecastLeft(q(100), q(30), q(20))).toBe(q(50))
  expect(forecastLeft(q(10), q(30), 0n)).toBe(0n)
})

const TODAY = toDay('2026-03-02')
const at = (days: number) => TODAY + days
const sale = (qty: number, day: number, id = `S${day}`): Demand => ({ kind: 'sales', ref: { type: 'sales.order', id, no: id }, date: at(day), qty: q(qty) })
const onHand = (qty: number): OpenSupply => ({ kind: 'on_hand', ref: { type: 'stock.on-hand', id: '', no: '' }, date: TODAY, qty: q(qty), reducible: false })
const buyOrder = (qty: number, day: number, over: Partial<OpenSupply> = {}): OpenSupply => ({ kind: 'purchase', ref: { type: 'purchase.order', id: `P${day}`, no: `P${day}` }, date: at(day), qty: q(qty), reducible: true, ...over })
const item = (variantId: string, demands: Demand[], supplies: OpenSupply[] = []): ItemInput => ({ variantId, warehouseId: 'W', demands, supplies })
const BOMS: Record<string, Array<[string, number]>> = { MASA: [['AYAK', 4], ['VIDA', 8]], AYAK: [['VIDA', 2]] }

async function run(items: ItemInput[], policies: Record<string, Partial<Omit<ItemPolicy, 'leadDays'>> & { lead?: number; none?: boolean }> = {}, over: Partial<PlanOptions> = {}) {
  const levels = lowLevels(Object.entries(BOMS).flatMap(([parent, lines]) => lines.map(([child]) => ({ parent, child }))))
  let id = 0
  const plans = await plan(
    items,
    { today: TODAY, horizon: TODAY + 90, freezeDays: 0, lateSupplyDays: 7, advanceMargin: 0, postponeMargin: 0, actions: true, ...over },
    {
      level: (v) => levels.get(v) ?? 0,
      policy: (v) => {
        const { lead = 2, none, ...rest } = policies[v] ?? {}
        return Promise.resolve(none ? undefined : { ...LOT, kind: BOMS[v] ? 'produce' as const : 'buy' as const, marginDays: 0, ...rest, leadDays: () => lead })
      },
      explode: (v, qty) => Promise.resolve((BOMS[v] ?? []).map(([variantId, per]) => ({ variantId, qty: qty * BigInt(per) }))),
      newId: () => `O${++id}`,
    }
  )
  const of = (v: string) => plans.find((p) => p.variantId === v)!
  return {
    of,
    orders: (v: string) => (of(v)?.orders ?? []).map((o) => [Number(o.qty) / 1000, o.start - TODAY, o.date - TODAY]),
    actions: (v: string) => of(v).actions.map((a) => [a.kind, a.supply.ref.no, Number(a.qty) / 1000, a.date - TODAY]),
  }
}

describe('ihtiyaç planlaması', () => {
  it('üç seviyeli reçete: yarı mamule üretim, hammaddeye satın alma; ihtiyaç başlangıç gününe kayar (kabul 6)', async () => {
    const r = await run([item('MASA', [sale(10, 20)], [onHand(4)]), item('AYAK', [], [onHand(4)])])
    expect(r.orders('MASA')).toEqual([[6, 18, 20]])
    expect(r.orders('AYAK')).toEqual([[20, 16, 18]])
    // Vida hem masadan (48, 18. gün) hem ayaktan (40, 16. gün) istenir.
    expect(r.orders('VIDA')).toEqual([[40, 14, 16], [48, 16, 18]])
    expect([r.of('AYAK').orders[0]!.orderKind, r.of('VIDA').orders[0]!.orderKind]).toEqual(['produce', 'buy'])
  })
  it('dönemlik yöntem ihtiyaçları birleştirir, dönem dışındaki ayrı kalır', async () => {
    const r = await run([item('X', [sale(5, 10), sale(6, 14), sale(7, 18)])], { X: { method: 'period', periodDays: 7 } })
    expect(r.orders('X')).toEqual([[11, 8, 10], [7, 16, 18]])
  })
  it('parti fazlası sonraki talebi karşılar', async () => {
    const r = await run([item('X', [sale(5, 10), sale(6, 14), sale(7, 18)])], { X: { multipleQty: q(12) } })
    expect(r.orders('X')).toEqual([[12, 8, 10], [12, 16, 18]])
  })
  it('emniyet stoğu korunur ama yakın talep onu kullanabilir', async () => {
    const far = await run([item('X', [sale(50, 80)], [onHand(50)])], { X: { safetyStock: q(50) } })
    expect(far.orders('X')).toEqual([[50, 78, 80]])
    const near = await run([item('X', [sale(30, 1)], [onHand(30)])], { X: { safetyStock: q(50) } })
    expect(near.orders('X')).toEqual([[50, 0, 2]])
    expect(near.of('X').demands.map(delayOf)).toEqual([0, 0])
  })
  it('dondurulan günlere öneri düşmez, gecikme görünür', async () => {
    const r = await run([item('X', [sale(5, 1)])], {}, { freezeDays: 5 })
    expect(r.orders('X')).toEqual([[5, 3, 5]])
    expect(r.of('X').demands.map(delayOf)).toEqual([4])
  })
  it('açık belgeler: öne al, ertele, azalt, iptal et', async () => {
    const early = await run([item('X', [sale(5, 10)], [buyOrder(5, 14)])])
    expect(early.orders('X')).toEqual([])
    expect(early.actions('X')).toEqual([['advance', 'P14', 5, 10]])
    expect((await run([item('X', [sale(5, 30)], [buyOrder(8, 10), buyOrder(3, 40)])])).actions('X')).toEqual([['decrease', 'P10', 5, 10], ['postpone', 'P10', 8, 30], ['cancel', 'P40', 0, 40]])
    expect((await run([item('X', [sale(5, 30)], [buyOrder(8, 30, { reducible: false }), buyOrder(3, 40, { reducible: false })])])).actions('X')).toEqual([])
    expect((await run([item('X', [sale(5, 10)], [buyOrder(5, 14)])], {}, { advanceMargin: 4 })).actions('X')).toEqual([])
    expect((await run([item('X', [sale(5, 10)], [buyOrder(10, 10)])], { X: { multipleQty: q(10) } })).actions('X')).toEqual([])
  })
  it('çok geç gelecek arz beklenmez; yeni öneri de yetişmeyecekse beklenir', async () => {
    expect((await run([item('X', [sale(5, 10)], [buyOrder(5, 30)])])).orders('X')).toEqual([[5, 8, 10]])
    expect((await run([item('X', [sale(5, 10)], [buyOrder(5, 30)])], { X: { lead: 40 } })).orders('X')).toEqual([])
  })
  it('ufuktan sonraki talep öneri doğurmaz ama açık belgeyi iptal ettirmez', async () => {
    const r = await run([item('X', [sale(5, 95), sale(5, 99)], [buyOrder(5, 95)])])
    expect([r.orders('X'), r.actions('X')]).toEqual([[], []])
  })
  it('hammadde gecikmesi üst seviyelere taşınır', async () => {
    const r = await run([item('MASA', [sale(1, 6)])], { VIDA: { lead: 10 } })
    // Vida en erken 10. gün gelir: ayak 12, masa 14.
    expect([r.orders('VIDA').map((o) => o[2]), r.orders('AYAK'), r.orders('MASA')]).toEqual([[10, 10], [[4, 10, 12]], [[1, 12, 14]]])
    expect(r.of('MASA').demands.map(delayOf)).toEqual([8])
    expect(fromDay(r.of('MASA').demands[0]!.ready!)).toBe('2026-03-16')
  })
  it('açık iş emrinin malzemesi gecikince iş emrinin bitişi de kayar', async () => {
    const wo = { type: 'manufacturing.work-order', id: 'W1', no: 'IE-1' }
    const r = await run([
      item('MASA', [sale(1, 5)], [{ kind: 'work_order', ref: wo, date: at(5), start: at(3), qty: q(1), reducible: true }]),
      item('VIDA', [{ kind: 'work_order', ref: wo, date: at(3), qty: q(8) }]),
    ], { VIDA: { lead: 9 } })
    expect(r.of('MASA').demands.map(delayOf)).toEqual([6])
  })
  it('elle planlanan ve reçetesiz üründe öneri yok, eksik görünür', async () => {
    const r = await run([item('X', [sale(5, 10)], [onHand(2)]), item('Y', [sale(5, 10)])], { X: { method: 'manual' }, Y: { none: true } })
    expect([r.orders('X'), r.orders('Y')]).toEqual([[], []])
    expect([r.of('X').demands[0]!.uncovered, r.of('Y').demands[0]!.ready]).toEqual([q(3), null])
  })
})
