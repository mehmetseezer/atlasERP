/**
 * Stok analiz raporları: yaşlandırma, ABC, devir hızı, ölü stok (Modül Kitapçığı stock, "Raporlar").
 * Hepsi hareketlerden hesaplanır; quants yalnızca anlık durumdur, geçmişi bilmez.
 */
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AGING_BUCKETS,
  GetAbcReport,
  GetAgingReport,
  GetDeadStockReport,
  GetTurnoverReport,
  type AbcClass,
  type AbcReportDto,
  type AbcRowDto,
  type AgingReportDto,
  type AgingRowDto,
  type DeadStockReportDto,
  type TurnoverReportDto,
  type TurnoverRowDto,
} from '../contracts/index.ts'
import { QTY, VALUE, divRound, format, parse } from '../domain/decimal.ts'
import { VALUATION_READ, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { LocationRow } from './rows.ts'
import { locationMap } from './stock-queries.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY = 86_400_000
const CONSUMPTION = new Set(['customer', 'production', 'scrap'])

/** Bir deponun stoğuna giren ya da çıkan miktar (işaretli). */
export interface Flow {
  readonly variantId: string
  readonly warehouseId: string
  readonly date: string
  readonly qty: bigint
  readonly value: bigint
  /** Müşteriye, üretime ya da fireye çıkış */
  readonly consumption: boolean
}

/** Hareketleri depo stoğu açısından akışa çevirir; aynı depo içindeki hareketler net sıfırdır, atlanır. */
export async function flows(deps: StockDeps, all?: Map<string, LocationRow>): Promise<Flow[]> {
  const locs = all ?? (await locationMap(deps))
  const out: Flow[] = []
  for (const m of await deps.t.moves.find({}, { orderBy: [['date', 'asc']] })) {
    const from = locs.get(m.from_location_id)
    const to = locs.get(m.to_location_id)
    const fromStock = !!from && isStock(from)
    const toStock = !!to && isStock(to)
    if (fromStock && toStock && from.warehouse_id === to.warehouse_id) continue
    const qty = parse(m.qty, QTY)
    const value = parse(m.value, VALUE)
    if (fromStock)
      out.push({ variantId: m.variant_id, warehouseId: from.warehouse_id!, date: m.date, qty: -qty, value: -value, consumption: !!to && CONSUMPTION.has(to.usage) })
    if (toStock) out.push({ variantId: m.variant_id, warehouseId: to.warehouse_id!, date: m.date, qty, value, consumption: false })
  }
  return out
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)
const shift = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10)
/** a / b yüzde olarak, ölçek 2 ("12.34") */
const percent = (a: bigint, b: bigint) => format(b === 0n ? 0n : divRound(a * 10000n, b), 2)

function period(input: { from?: string; to?: string }, today: string) {
  const to = input.to ?? today
  const from = input.from ?? shift(to, -364)
  return { from, to }
}

function readPeriod(input: unknown) {
  const r = new InputReader(input ?? {})
  const from = r.text('from', { pattern: DATE })
  const to = r.text('to', { pattern: DATE })
  const warehouseId = r.text('warehouseId', { pattern: ID })
  r.done()
  return { ...(from ? { from } : {}), ...(to ? { to } : {}), ...(warehouseId ? { warehouseId } : {}) }
}

export function analysisQueryHandlers(deps: StockDeps) {
  const products = async (ids: Iterable<string>) => {
    const out = new Map<string, StockProduct | undefined>()
    for (const id of ids) if (!out.has(id)) out.set(id, await deps.catalog.product(id))
    return out
  }
  const cells = (p: StockProduct | undefined, variantId: string) => ({
    variantId,
    variantCode: p?.code ?? '?',
    variantName: p?.name ?? 'Bilinmeyen ürün',
    uomCode: p?.uomCode ?? '',
  })
  const warehouseCodes = async () => new Map((await deps.t.warehouses.find()).map((w) => [w.id, w.code]))

  /** ürün|depo anahtarıyla eldeki miktar ve değer (verilen tarihe kadar, o gün dahil) */
  const balances = (list: readonly Flow[], asOf: string, warehouseId?: string) => {
    const out = new Map<string, { variantId: string; warehouseId: string; qty: bigint; value: bigint; flows: Flow[] }>()
    for (const f of list) {
      if (f.date > asOf || (warehouseId && f.warehouseId !== warehouseId)) continue
      const k = `${f.variantId}|${f.warehouseId}`
      const b = out.get(k) ?? { variantId: f.variantId, warehouseId: f.warehouseId, qty: 0n, value: 0n, flows: [] }
      b.qty += f.qty
      b.value += f.value
      b.flows.push(f)
      out.set(k, b)
    }
    return out
  }

  const aging: QueryHandlerRegistration<{ asOf?: string; warehouseId?: string }, AgingReportDto> = {
    query: GetAgingReport,
    access: VALUATION_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const asOf = r.text('asOf', { pattern: DATE })
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { ...(asOf ? { asOf } : {}), ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const asOf = input.asOf ?? ctx.now().toISOString().slice(0, 10)
      const all = balances(await flows(deps), asOf, input.warehouseId)
      const names = await products([...all.values()].map((b) => b.variantId))
      const codes = await warehouseCodes()
      const limits = [30, 60, 90, 180]
      const rows: AgingRowDto[] = []
      for (const b of all.values()) {
        if (b.qty <= 0n) continue
        // Eldeki miktar en yeni girişlerden kalmıştır: girişler yeniden eskiye tüketilir.
        const buckets = AGING_BUCKETS.map(() => 0n)
        let left = b.qty
        let weighted = 0n
        let oldest: string | null = null
        for (const f of b.flows.filter((x) => x.qty > 0n).reverse()) {
          if (left === 0n) break
          const take = f.qty < left ? f.qty : left
          const age = days(f.date, asOf)
          const i = limits.findIndex((l) => age <= l)
          buckets[i === -1 ? buckets.length - 1 : i]! += take
          weighted += take * BigInt(age)
          oldest = f.date
          left -= take
        }
        // Girişi kayıtlı olmayan kalan (negatif stokla başlamış geçmiş) en eski dilime yazılır.
        if (left > 0n) buckets[buckets.length - 1]! += left
        rows.push({
          ...cells(names.get(b.variantId), b.variantId),
          warehouseId: b.warehouseId,
          warehouseCode: codes.get(b.warehouseId) ?? '',
          qty: format(b.qty, QTY),
          value: format(b.value, VALUE),
          buckets: buckets.map((q) => format(q, QTY)),
          averageAge: Number(divRound(weighted, b.qty)),
          oldestDate: oldest,
        })
      }
      rows.sort((a, b) => b.averageAge - a.averageAge || a.variantCode.localeCompare(b.variantCode))
      return { asOf, buckets: [...AGING_BUCKETS], rows }
    },
  }

  const abc: QueryHandlerRegistration<{ from?: string; to?: string; warehouseId?: string }, AbcReportDto> = {
    query: GetAbcReport,
    access: VALUATION_READ,
    validate: readPeriod,
    async handle(input, ctx) {
      const { from, to } = period(input, ctx.now().toISOString().slice(0, 10))
      const used = new Map<string, { qty: bigint; value: bigint }>()
      for (const f of await flows(deps)) {
        if (!f.consumption || f.date < from || f.date > to || (input.warehouseId && f.warehouseId !== input.warehouseId)) continue
        const u = used.get(f.variantId) ?? { qty: 0n, value: 0n }
        used.set(f.variantId, { qty: u.qty - f.qty, value: u.value - f.value })
      }
      const total = [...used.values()].reduce((a, u) => a + u.value, 0n)
      const names = await products(used.keys())
      let running = 0n
      const rows: AbcRowDto[] = [...used]
        .sort((a, b) => (b[1].value > a[1].value ? 1 : b[1].value < a[1].value ? -1 : 0))
        .map(([variantId, u]) => {
          // Sınıf, ürün eklenmeden önceki birikimli paya göre: payı %80'i aşan ilk ürün de A'dır.
          const before = total === 0n ? 0n : divRound(running * 10000n, total)
          running += u.value
          const cls: AbcClass = before < 8000n ? 'A' : before < 9500n ? 'B' : 'C'
          return {
            ...cells(names.get(variantId), variantId),
            qty: format(u.qty, QTY),
            value: format(u.value, VALUE),
            share: percent(u.value, total),
            cumulativeShare: percent(running, total),
            class: cls,
          }
        })
      const summary = (['A', 'B', 'C'] as const).map((c) => {
        const list = rows.filter((r) => r.class === c)
        const value = list.reduce((a, r) => a + parse(r.value, VALUE), 0n)
        return { class: c, count: list.length, value: format(value, VALUE), share: percent(value, total) }
      })
      return { from, to, currencyCode: await deps.catalog.currencyCode(), totalValue: format(total, VALUE), rows, summary }
    },
  }

  const turnover: QueryHandlerRegistration<{ from?: string; to?: string; warehouseId?: string }, TurnoverReportDto> = {
    query: GetTurnoverReport,
    access: VALUATION_READ,
    validate: readPeriod,
    async handle(input, ctx) {
      const { from, to } = period(input, ctx.now().toISOString().slice(0, 10))
      const span = days(from, to) + 1
      const per = new Map<string, { opening: bigint; closing: bigint; consumed: bigint }>()
      for (const f of await flows(deps)) {
        if (f.date > to || (input.warehouseId && f.warehouseId !== input.warehouseId)) continue
        const p = per.get(f.variantId) ?? { opening: 0n, closing: 0n, consumed: 0n }
        if (f.date < from) p.opening += f.value
        p.closing += f.value
        if (f.consumption && f.date >= from) p.consumed -= f.value
        per.set(f.variantId, p)
      }
      const names = await products(per.keys())
      const rows: TurnoverRowDto[] = []
      for (const [variantId, p] of per) {
        const average = divRound(p.opening + p.closing, 2n)
        if (average === 0n && p.consumed === 0n) continue
        const turns = average > 0n ? divRound(p.consumed * 100n, average) : null
        rows.push({
          ...cells(names.get(variantId), variantId),
          openingValue: format(p.opening, VALUE),
          closingValue: format(p.closing, VALUE),
          averageValue: format(average, VALUE),
          consumedValue: format(p.consumed, VALUE),
          turnover: turns === null ? null : format(turns, 2),
          daysOnHand: turns && turns > 0n ? Number(divRound(BigInt(span) * 100n, turns)) : null,
        })
      }
      rows.sort((a, b) => Number(b.turnover ?? -1) - Number(a.turnover ?? -1) || a.variantCode.localeCompare(b.variantCode))
      return { from, to, days: span, rows }
    },
  }

  const dead: QueryHandlerRegistration<{ idleDays?: number; warehouseId?: string }, DeadStockReportDto> = {
    query: GetDeadStockReport,
    access: VALUATION_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const idleDays = r.int('idleDays', { min: 1, max: 3650 })
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { ...(idleDays !== undefined ? { idleDays } : {}), ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const asOf = ctx.now().toISOString().slice(0, 10)
      const idle = input.idleDays ?? 180
      const all = balances(await flows(deps), asOf, input.warehouseId)
      const names = await products([...all.values()].map((b) => b.variantId))
      const codes = await warehouseCodes()
      const rows = [...all.values()]
        .filter((b) => b.qty > 0n)
        .map((b) => {
          const consumed = b.flows.filter((f) => f.consumption)
          const lastConsumedOn = consumed.length ? consumed[consumed.length - 1]!.date : null
          const since = lastConsumedOn ?? b.flows.find((f) => f.qty > 0n)?.date ?? asOf
          return { b, lastConsumedOn, idleDays: days(since, asOf) }
        })
        .filter((x) => x.idleDays >= idle)
        .map(({ b, lastConsumedOn, idleDays }) => ({
          ...cells(names.get(b.variantId), b.variantId),
          warehouseId: b.warehouseId,
          warehouseCode: codes.get(b.warehouseId) ?? '',
          qty: format(b.qty, QTY),
          value: format(b.value, VALUE),
          lastConsumedOn,
          idleDays,
        }))
        .sort((a, b) => b.idleDays - a.idleDays || a.variantCode.localeCompare(b.variantCode))
      const total = rows.reduce((a, r) => a + parse(r.value, VALUE), 0n)
      return { asOf, idleDays: idle, currencyCode: await deps.catalog.currencyCode(), totalValue: format(total, VALUE), rows }
    },
  }

  return [aging, abc, turnover, dead]
}
