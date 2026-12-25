/**
 * İhtiyaç planlaması hesabı (Modül Kitapçığı manufacturing, iş kuralı 8). Saf hesap: veriyi application/mrp.ts verir.
 *
 * Her ürün ve depo düşük seviye kodu sırasıyla planlanır: talepler tarih sırasıyla önce eldeki stoka, sonra açık arza
 * eşlenir; açıkta kalan için parti kuralıyla öneri doğar ve önerinin malzemeleri alt seviyeye talep olur. Eşlemeler
 * (Peg) "bu öneri neden var" sorusunun ve gecikme hesabının kaynağıdır.
 *
 * Tarihler gün numarasıdır (1970'ten beri), miktarlar ölçek 3 bigint.
 */
import { divCeil, max, min } from './decimal.ts'

const DAY = 86_400_000
export const toDay = (date: string): number => Math.round(Date.parse(date) / DAY)
export const fromDay = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10)

export const LOT_METHODS = ['lot_for_lot', 'fixed', 'period', 'min_max', 'manual'] as const
export type LotMethod = (typeof LOT_METHODS)[number]

export interface LotPolicy {
  readonly method: LotMethod
  /** `fixed`: her önerinin miktarı */
  readonly fixedQty: bigint
  /** `period`: birleştirilen gün sayısı */
  readonly periodDays: number
  /** 0 ise sınır yoktur */
  readonly minQty: bigint
  readonly multipleQty: bigint
  readonly maxQty: bigint
  /** Emniyet stoğu; `min_max` yönteminde en az seviye */
  readonly safetyStock: bigint
  /** `min_max`: tamamlanacak seviye */
  readonly maxStock: bigint
  /** Birimin en küçük adımı (adet için 1.000) */
  readonly step: bigint
}

export interface ItemPolicy extends LotPolicy {
  readonly kind: 'produce' | 'buy'
  /** Üretim ya da tedarik süresi (gün) */
  readonly leadDays: (qty: bigint) => number
  /** Mal ihtiyaçtan bu kadar gün önce hazır olsun */
  readonly marginDays: number
}

export type DemandKind = 'sales' | 'forecast' | 'work_order' | 'planned' | 'reservation' | 'transfer' | 'shortfall' | 'safety'
export type SupplyKind = 'on_hand' | 'work_order' | 'purchase' | 'transfer' | 'planned'

export interface DocRef {
  readonly type: string
  readonly id: string
  readonly no: string
}
export interface Demand {
  readonly kind: DemandKind
  readonly ref: DocRef
  readonly date: number
  readonly qty: bigint
}
export interface OpenSupply {
  readonly kind: Exclude<SupplyKind, 'planned'>
  readonly ref: DocRef
  readonly date: number
  readonly qty: bigint
  /** İş emrinin başlangıcı; malzemesi gecikirse bitişi de kayar */
  readonly start?: number
  /** Miktarı azaltılabilir ya da iptal edilebilir */
  readonly reducible: boolean
  /** Belgede tarih yok: tarih değişikliği önerilmez */
  readonly undated?: boolean
}
export interface ItemInput {
  readonly variantId: string
  readonly warehouseId: string
  readonly demands: Demand[]
  readonly supplies: OpenSupply[]
}

export interface SupplyNode {
  readonly kind: SupplyKind
  readonly ref: DocRef
  readonly qty: bigint
  left: bigint
  /** Gerçekçi tarih; malzeme gecikmesiyle ileri kayabilir */
  date: number
  start: number
  readonly open?: OpenSupply
  /** Malzeme ihtiyaçları (öneri ya da açık iş emri) */
  readonly components: DemandNode[]
}
export interface DemandNode extends Demand {
  /** Bugünden önceyse bugün */
  readonly day: number
  readonly pegs: Peg[]
  /** Karşılanamayan miktar (elle planlanan ya da reçetesiz ürün) */
  uncovered: bigint
  /** Bütün miktarın hazır olacağı gün; karşılanamıyorsa null */
  ready: number | null
}
export interface Peg {
  readonly demand: DemandNode
  readonly supply: SupplyNode
  readonly qty: bigint
}

export interface PlannedOrder extends SupplyNode {
  readonly orderKind: 'produce' | 'buy'
  /** İhtiyaç tarihi */
  readonly needed: number
}
export type ActionKind = 'advance' | 'postpone' | 'decrease' | 'cancel'
export interface Action {
  readonly kind: ActionKind
  readonly supply: SupplyNode
  /** Önerilen tarih (öne al, ertele) */
  readonly date: number
  /** Önerilen miktar (azalt) */
  readonly qty: bigint
}
export interface ItemPlan {
  readonly variantId: string
  readonly warehouseId: string
  readonly level: number
  readonly demands: DemandNode[]
  readonly supplies: SupplyNode[]
  readonly orders: PlannedOrder[]
  readonly actions: Action[]
}

export interface PlanOptions {
  readonly today: number
  /** Son planlanan gün; sonraki talepler açık arzı kullanır ama öneri doğurmaz */
  readonly horizon: number
  /** Yarından başlayarak bu kadar gün içine yeni öneri düşmez, açık belge için değişiklik önerilmez */
  readonly freezeDays: number
  /** Açık arz ihtiyaçtan en çok bu kadar gün geç geliyorsa yeni öneri yerine o beklenir */
  readonly lateSupplyDays: number
  readonly advanceMargin: number
  readonly postponeMargin: number
  /** false ise açık belgeler için değişiklik önerilmez */
  readonly actions: boolean
}
export interface PlanPorts {
  /** Ürünün düşük seviye kodu; reçetede geçmeyen ürün 0 */
  level(variantId: string): number
  /** undefined: ürün için öneri üretilemez, eksik karşılanamayan olarak kalır */
  policy(variantId: string, warehouseId: string): Promise<ItemPolicy | undefined>
  /** Tek seviye reçete patlatması */
  explode(variantId: string, qty: bigint, date: number): Promise<ReadonlyArray<{ readonly variantId: string; readonly qty: bigint }>>
  newId(): string
}

const up = (qty: bigint, step: bigint): bigint => (step > 1n ? divCeil(qty, step) * step : qty)
const sum = (rows: readonly { readonly qty: bigint }[]): bigint => rows.reduce((total, r) => total + r.qty, 0n)
/** Bir ihtiyacın bölünebileceği en çok öneri; kalan son öneriye eklenir. */
const MAX_ORDERS = 200

/** Net ihtiyacın parti kuralına göre öneri miktarları */
export function lotSizes(p: LotPolicy, net: bigint): bigint[] {
  if (net <= 0n) return []
  if (p.method === 'fixed' && p.fixedQty > 0n) {
    const count = divCeil(net, p.fixedQty)
    if (count <= BigInt(MAX_ORDERS)) return Array.from({ length: Number(count) }, () => p.fixedQty)
    return [...Array.from({ length: MAX_ORDERS - 1 }, () => p.fixedQty), p.fixedQty * (count - BigInt(MAX_ORDERS - 1))]
  }
  const size = (qty: bigint) => up(up(max(qty, p.minQty), p.multipleQty), p.step)
  let total = net
  if (p.method === 'min_max' && p.maxStock > p.safetyStock) {
    const fill = net + p.maxStock - p.safetyStock
    // Kat miktarı en çok seviyeyi aşmayan en büyük değere iner; o değer ihtiyacı karşılamıyorsa yukarı yuvarlanır.
    const below = p.multipleQty > 0n ? (fill / p.multipleQty) * p.multipleQty : fill
    total = below >= net ? below : up(fill, p.multipleQty)
  }
  if (p.maxQty <= 0n || size(total) <= p.maxQty) return [size(total)]
  const whole = p.multipleQty > 0n ? (p.maxQty / p.multipleQty) * p.multipleQty : p.maxQty
  const chunk = whole > 0n ? whole : p.maxQty
  const out: bigint[] = []
  let rest = total
  while (rest > chunk && out.length < MAX_ORDERS - 1) {
    out.push(chunk)
    rest -= chunk
  }
  return [...out, size(rest)]
}

/** Satış tahmininden aynı dönemin gerçek siparişleri ve sevkleri düşülür. */
export const forecastLeft = (forecast: bigint, ordered: bigint, shipped: bigint): bigint => max(forecast - ordered - shipped, 0n)

/** Düşük seviye kodu: ürünün bütün reçetelerdeki en derin yeri. `parents` ürünün geçtiği mamullerdir. */
export function lowLevels(edges: ReadonlyArray<{ readonly parent: string; readonly child: string }>): Map<string, number> {
  const parents = new Map<string, string[]>()
  for (const e of edges) parents.set(e.child, [...(parents.get(e.child) ?? []), e.parent])
  const levels = new Map<string, number>()
  const visit = (id: string, path: ReadonlySet<string>): number => {
    const known = levels.get(id)
    if (known !== undefined) return known
    // Döngülü reçete kaydedilemez; yine de sonsuz dönülmesin.
    if (path.has(id)) return 0
    const next = new Set(path).add(id)
    const level = (parents.get(id) ?? []).reduce((deepest, parent) => Math.max(deepest, visit(parent, next) + 1), 0)
    levels.set(id, level)
    return level
  }
  for (const id of new Set(edges.flatMap((e) => [e.parent, e.child]))) visit(id, new Set())
  return levels
}

function peg(demand: DemandNode, supply: SupplyNode, qty: bigint): Peg {
  const row = { demand, supply, qty }
  supply.left -= qty
  demand.pegs.push(row)
  return row
}

const demandNode = (d: Demand, today: number): DemandNode => ({ ...d, day: Math.max(d.date, today), pegs: [], uncovered: 0n, ready: null })
const supplyNode = (s: OpenSupply, today: number): SupplyNode => ({ kind: s.kind, ref: s.ref, qty: s.qty, left: s.qty, date: Math.max(s.date, today), start: Math.max(s.start ?? s.date, today), open: s, components: [] })

/** Bir ürünün bir depodaki planı */
function planItem(input: ItemInput, level: number, policy: ItemPolicy | undefined, o: PlanOptions, newId: () => string, useDemands: DemandNode[]): ItemPlan {
  const { today } = o
  const earliest = (qty: bigint) => today + Math.max(policy?.leadDays(qty) ?? 0, o.freezeDays)
  const supplies = input.supplies.map((s) => supplyNode(s, today)).sort((a, b) => Number(b.kind === 'on_hand') - Number(a.kind === 'on_hand') || a.date - b.date)
  const demands = [...useDemands]
  // Emniyet stoğu, yeni malın gelebileceği ilk günden önceki taleplerden sonra ayrılır: yakın talep onu kullanabilir.
  if (policy && policy.method !== 'manual' && policy.safetyStock > 0n)
    demands.push(demandNode({ kind: 'safety', ref: { type: 'manufacturing.safety-stock', id: '', no: '' }, date: earliest(policy.safetyStock), qty: policy.safetyStock }, today))
  demands.sort((a, b) => a.day - b.day || Number(a.kind === 'safety') - Number(b.kind === 'safety') || Number(a.kind === 'forecast') - Number(b.kind === 'forecast'))

  const orders: PlannedOrder[] = []
  let bucket: { until: number; needs: Array<{ demand: DemandNode; qty: bigint }> } | undefined
  const close = () => {
    if (!bucket || !policy) return
    const { needs } = bucket
    bucket = undefined
    const needed = needs.reduce((day, n) => Math.min(day, n.demand.day), needs[0]!.demand.day)
    for (const qty of lotSizes(policy, sum(needs))) {
      const lead = policy.leadDays(qty)
      const due = Math.max(needed - policy.marginDays, today + Math.max(lead, o.freezeDays))
      const order: PlannedOrder = { kind: 'planned', ref: { type: 'manufacturing.mrp-suggestion', id: newId(), no: '' }, qty, left: qty, date: due, start: due - lead, components: [], orderKind: policy.kind, needed }
      orders.push(order)
      for (const n of needs) {
        const part = min(n.qty, order.left)
        if (part <= 0n) continue
        peg(n.demand, order, part)
        n.qty -= part
      }
    }
  }

  for (const d of demands) {
    if (bucket && d.day > bucket.until) close()
    let need = d.qty
    const take = (s: SupplyNode) => {
      const part = min(need, s.left)
      if (part <= 0n) return
      peg(d, s, part)
      need -= part
    }
    for (const s of supplies) {
      if (need <= 0n) break
      // Geç gelecek arz, yeni bir öneriden önce gelecekse yine beklenir.
      if (s.date <= Math.max(d.day + o.lateSupplyDays, earliest(need))) take(s)
    }
    for (const s of orders) if (need > 0n) take(s)
    if (need <= 0n || d.day > o.horizon) continue
    if (!policy || policy.method === 'manual') {
      d.uncovered = need
      continue
    }
    bucket ??= { until: policy.method === 'period' ? d.day + Math.max(1, policy.periodDays) - 1 : d.day - 1, needs: [] }
    bucket.needs.push({ demand: d, qty: need })
    if (policy.method !== 'period') close()
  }
  close()
  const pegs = demands.flatMap((d) => d.pegs)
  return { variantId: input.variantId, warehouseId: input.warehouseId, level, demands, supplies, orders, actions: o.actions ? actionsOf(supplies, pegs, policy, o) : [] }
}

/** Açık belgeler için öne al, ertele, azalt ve iptal et önerileri */
function actionsOf(supplies: readonly SupplyNode[], pegs: readonly Peg[], policy: ItemPolicy | undefined, o: PlanOptions): Action[] {
  const out: Action[] = []
  const frozen = o.today + o.freezeDays
  for (const s of supplies) {
    if (!s.open || s.kind === 'on_hand') continue
    if (o.freezeDays > 0 && s.date <= frozen) continue
    const mine = pegs.filter((p) => p.supply === s)
    const used = sum(mine)
    if (used === 0n) {
      if (s.open.reducible) out.push({ kind: 'cancel', supply: s, date: s.date, qty: 0n })
      continue
    }
    if (s.open.reducible && s.left > 0n && policy?.method !== 'min_max') {
      // Parti kuralının zorunlu kıldığı fazlalık azaltılmaz.
      const wanted = policy && policy.method !== 'manual' ? lotSizes(policy, used).reduce((a, b) => a + b, 0n) : used
      if (wanted < s.qty) out.push({ kind: 'decrease', supply: s, date: s.date, qty: wanted })
    }
    const real = mine.filter((p) => p.demand.kind !== 'safety')
    if (!real.length || s.open.undated) continue
    const target = Math.max(o.today, Math.min(...real.map((p) => p.demand.day)) - (policy?.marginDays ?? 0))
    if (s.open.date > target + o.advanceMargin) out.push({ kind: 'advance', supply: s, date: target, qty: s.qty })
    else if (real.length === mine.length && s.date < target - o.postponeMargin) out.push({ kind: 'postpone', supply: s, date: target, qty: s.qty })
  }
  return out
}

/**
 * Bütün ürünlerin planı. `workOrders` açık iş emirlerinin malzeme talepleridir (iş emri kimliği → talepler); aynı talepler
 * `items` içinde malzemenin ürününde de bulunur.
 */
export async function plan(items: readonly ItemInput[], o: PlanOptions, ports: PlanPorts): Promise<ItemPlan[]> {
  interface Slot {
    readonly input: ItemInput
    readonly demands: DemandNode[]
  }
  const slots = new Map<string, Slot>()
  const slot = (variantId: string, warehouseId: string): Slot => {
    const key = `${variantId}|${warehouseId}`
    let found = slots.get(key)
    if (!found) slots.set(key, (found = { input: { variantId, warehouseId, demands: [], supplies: [] }, demands: [] }))
    return found
  }
  const workOrderNeeds = new Map<string, DemandNode[]>()
  for (const i of items) {
    const s = slot(i.variantId, i.warehouseId)
    s.input.supplies.push(...i.supplies)
    for (const d of i.demands) {
      const node = demandNode(d, o.today)
      s.demands.push(node)
      if (d.kind === 'work_order') workOrderNeeds.set(d.ref.id, [...(workOrderNeeds.get(d.ref.id) ?? []), node])
    }
  }

  const plans: ItemPlan[] = []
  const done = new Set<Slot>()
  for (;;) {
    // Sıradaki seviye: planlanmamış ürünlerin en sığı. Malzemeler hep daha derindedir.
    const waiting = [...slots.values()].filter((s) => !done.has(s))
    if (!waiting.length) break
    const level = Math.min(...waiting.map((s) => ports.level(s.input.variantId)))
    for (const s of waiting.filter((w) => ports.level(w.input.variantId) === level)) {
      done.add(s)
      const { variantId, warehouseId } = s.input
      const p = planItem(s.input, level, await ports.policy(variantId, warehouseId), o, () => ports.newId(), s.demands)
      plans.push(p)
      for (const order of p.orders) {
        if (order.orderKind !== 'produce') continue
        for (const c of await ports.explode(variantId, order.qty, order.start)) {
          if (c.qty <= 0n || ports.level(c.variantId) <= level) continue
          const node = demandNode({ kind: 'planned', ref: order.ref, date: order.start, qty: c.qty }, o.today)
          order.components.push(node)
          slot(c.variantId, warehouseId).demands.push(node)
        }
      }
    }
  }
  settleDates(plans, workOrderNeeds, o.today)
  return plans
}

/** Gecikme: malzemesi geç gelen üretimin bitişi kayar; en derin seviyeden yukarı doğru hesaplanır. */
function settleDates(plans: readonly ItemPlan[], workOrderNeeds: ReadonlyMap<string, DemandNode[]>, today: number): void {
  for (const p of [...plans].sort((a, b) => b.level - a.level)) {
    for (const s of [...p.supplies, ...p.orders]) {
      const needs = s.kind === 'work_order' ? (workOrderNeeds.get(s.ref.id) ?? []) : s.components
      const ready = needs.reduce((day, n) => Math.max(day, n.ready ?? 0), 0)
      const start = Math.max(s.start, today)
      if (ready <= start) continue
      s.date += ready - start
      s.start = ready
    }
    for (const d of p.demands) d.ready = d.uncovered > 0n ? null : d.pegs.reduce((day, x) => Math.max(day, x.supply.date), d.day)
  }
}

/** Talebin gecikmesi (gün) */
export const delayOf = (d: DemandNode): number => (d.ready === null ? 0 : Math.max(0, d.ready - d.day))
