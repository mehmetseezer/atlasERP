/**
 * Bir işin birden çok araçla taşınması (ADR-0076): depoya çekip sonra sevk, yolda araç değiştirme, yükü iki araca bölme,
 * dönüş. Ayaksız iş ana işe dönüşür, yerine geçen ilk ayak aracını ve durumunu devralır; sonraki bölmeler ayaklar arasına girer.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { DeliverStop, ListOrderLegs, MergeOrder, SplitOrder, type DeliveryResult, type OrderDto, type OrderGoodsLine, type OrderStopDto, type SplitOrderInput } from '../contracts/index.ts'
import { shareSale, type LegKind } from '../domain/legs.ts'
import { syncDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import { recalculate, rollUp } from './flow.ts'
import { assertLeaf, stopsOf } from './leg-rules.ts'
import { orderChanges, readGoods, readResult, toOrder, type OrderRow } from './order.ts'
import { invalid } from './rules.ts'

const RESOURCE = 'logistics.order'
const PLAN = { permission: 'logistics.order.plan' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/
const KILOS = /^\d{1,13}([.,]\d{1,4})?$/

const legsOf = ({ t }: LogisticsDeps, parentId: string) => t.orders.find({ parent_id: parentId }, { orderBy: [['leg_no', 'asc']] })

/** Ana işin satışını ayaklara dağıtır, araç verilmiş ayakların seferlerini yeniden hesaplar. */
export async function spreadSale(deps: LogisticsDeps, parentId: string): Promise<void> {
  const { t } = deps
  const parent = (await t.orders.findOne({ id: parentId }))!
  const legs = await legsOf(deps, parentId)
  const sales = shareSale(parent.sale_amount, legs.map((l) => ({ kind: l.leg_kind as LegKind, weightKg: l.weight_kg, pallets: l.pallets })))
  for (const [i, leg] of legs.entries()) if (leg.sale_amount !== sales[i]) await t.orders.update({ id: leg.id }, { sale_amount: sales[i]! })
  for (const trip of new Set(legs.flatMap((l) => l.trip_id ?? []))) await recalculate(deps, trip)
  await rollUp(t, legs)
}

/** Ayaksız işi ana işe çevirir; yerine geçen ilk ayağı döner. Depoda işlenmiş kayıt ana işte kalır. */
async function toParent(deps: LogisticsDeps, ctx: HandlerContext, row: OrderRow): Promise<OrderRow> {
  const { t, depot } = deps
  const kept = !!row.depot_transfer_id && depot.ready() && (await depot.close(row.id)).completed
  const now = ctx.now().toISOString()
  const leg: OrderRow = {
    ...row,
    id: ctx.newId(),
    number: `${row.number}/1`,
    parent_id: row.id,
    leg_no: 1,
    leg_kind: 'main',
    notes: '',
    tracking_token: '',
    charges: '[]',
    charges_total: '0',
    ...(kept ? { depot: null, warehouse_id: null, goods: '[]' } : {}),
    depot_transfer_id: null,
    depot_transfer_no: '',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await t.orders.insert(leg)
  await t.orders.update({ id: row.id }, { has_legs: 1, trip_id: null, ...(kept ? {} : { depot_transfer_id: null, depot_transfer_no: '' }) })
  await t.offers.update({ order_id: row.id }, { order_id: leg.id })
  return { ...leg, ...(await syncDepot(deps, leg.id)) }
}

/** Yeni ayağı bölünenin hemen arkasına koyar. */
async function addLeg({ t }: LogisticsDeps, ctx: HandlerContext, from: OrderRow, patch: Partial<OrderRow>): Promise<OrderRow> {
  const siblings = await t.orders.find({ parent_id: from.parent_id! })
  const parent = (await t.orders.findOne({ id: from.parent_id! }))!
  for (const s of siblings) if (s.leg_no > from.leg_no) await t.orders.update({ id: s.id }, { leg_no: s.leg_no + 1 })
  const last = Math.max(...siblings.map((s) => Number(s.number.split('/').at(-1))))
  const now = ctx.now().toISOString()
  const leg: OrderRow = {
    ...from,
    id: ctx.newId(),
    number: `${parent.number}/${last + 1}`,
    leg_no: from.leg_no + 1,
    sale_amount: null,
    stops: '[]',
    depot: null,
    warehouse_id: null,
    goods: '[]',
    depot_transfer_id: null,
    depot_transfer_no: '',
    trip_id: null,
    cost: null,
    profit: null,
    delivered_on: null,
    delivered_to: '',
    delivery_result: null,
    delivery_note: '',
    notes: '',
    tracking_token: '',
    status: 'requested',
    ...patch,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await t.orders.insert(leg)
  return leg
}

const number = (v: string | null) => Number(v ?? 0)

/** Bölünen ayağın kalan yükü; yeni araca verilen miktar elde olandan az olmalıdır. */
function remainder(row: OrderRow, input: SplitOrderInput): Pick<OrderRow, 'weight_kg' | 'pallets' | 'goods'> {
  if (!input.weightKg && !input.pallets) throw invalid('weightKg', __('yeni araca verilecek ağırlığı ya da paleti yazın'))
  if (input.weightKg && number(row.weight_kg) <= Number(input.weightKg)) throw invalid('weightKg', __('işin ağırlığından az olmalı'))
  if (input.pallets && (row.pallets ?? 0) <= input.pallets) throw invalid('pallets', __('işin paletinden az olmalı'))
  const goods = JSON.parse(row.goods) as OrderGoodsLine[]
  const taken = new Map((input.goods ?? []).map((g) => [g.variantId, g.qty]))
  if (row.depot && !taken.size) throw invalid('goods', __('yeni araca yüklenecek malları yazın'))
  const left = goods.flatMap((g) => {
    const qty = taken.get(g.variantId)
    if (qty === undefined) return [g]
    taken.delete(g.variantId)
    if (compareDecimals(qty, g.qty) > 0) throw invalid('goods', __('bu işte o kadar mal yok'))
    const rest = ((Math.round(Number(g.qty) * 1000) - Math.round(Number(qty) * 1000)) / 1000).toString()
    return Number(rest) ? [{ variantId: g.variantId, qty: rest }] : []
  })
  if (taken.size) throw invalid('goods', __('bu işin malları arasında olmayan ürün var'))
  if (row.depot && !left.length) throw invalid('goods', __('bölünen işte de mal kalmalı'))
  return {
    weight_kg: input.weightKg ? String(Math.round((number(row.weight_kg) - Number(input.weightKg)) * 10_000) / 10_000) : row.weight_kg,
    pallets: input.pallets ? row.pallets! - input.pallets : row.pallets,
    goods: JSON.stringify(left),
  }
}

/** Bölünen ayağın ve yeni ayağın değişen kolonları */
function plan(row: OrderRow, input: SplitOrderInput): { first: Partial<OrderRow>; second: Partial<OrderRow> } {
  const goods = JSON.stringify(input.goods ?? JSON.parse(row.goods))
  const inOurDepot = (direction: 'in' | 'out') => (input.warehouseId ? { depot: direction, warehouse_id: input.warehouseId, goods } : {})
  if (input.warehouseId && goods === '[]') throw invalid('goods', __('depoya girecek malları yazın'))
  if (input.mode === 'share') {
    const first = remainder(row, input)
    const { depot, warehouse_id, stops } = row
    return { first, second: { leg_kind: row.leg_kind, weight_kg: input.weightKg ?? null, pallets: input.pallets ?? null, depot, warehouse_id, goods: JSON.stringify(input.goods ?? []), stops } }
  }
  const at = { place: input.place!, address: input.address ?? '', contact: input.contact ?? '' }
  if (input.mode === 'return')
    return {
      first: {},
      second: {
        leg_kind: 'return',
        load_place: row.unload_place, load_address: row.unload_address, load_on: input.on!, load_time: '', load_contact: [row.receiver, row.receiver_phone].filter(Boolean).join(', '),
        unload_place: at.place, unload_address: at.address, unload_on: null, unload_time: '', receiver: at.contact, receiver_phone: '',
        weight_kg: input.weightKg ?? null, pallets: input.pallets ?? null,
        ...inOurDepot('in'),
      },
    }
  if (input.warehouseId && row.depot) throw invalid('warehouseId', __('bu ayak zaten depodan çıkıyor ya da depoya giriyor; aktarma yerini depo seçmeden yazın'))
  // Alınmış yük ve yapılmış durak ilk araçtadır; bırakılacak duraklara ikinci araç gider.
  const stops = stopsOf(row)
  const stays = (s: OrderStopDto) => !!s.result || s.kind === 'load'
  const loaded = row.status === 'in_transit'
  return {
    first: {
      // Yükü yolda devreden araç teslimatın bir bölümünü yapmıştır; depoya çeken araç yalnızca maliyettir.
      leg_kind: row.leg_kind === 'main' && !loaded ? 'collect' : row.leg_kind,
      unload_place: at.place, unload_address: at.address, unload_on: input.on!, unload_time: '', receiver: at.contact, receiver_phone: '',
      stops: JSON.stringify(stops.filter(stays)),
      ...(row.depot === 'in' ? { depot: null, warehouse_id: null, goods: '[]' } : inOurDepot('in')),
    },
    second: {
      load_place: at.place, load_address: at.address, load_on: input.departOn ?? input.on!, load_time: '', load_contact: at.contact,
      unload_on: row.unload_on && row.unload_on >= (input.departOn ?? input.on!) ? row.unload_on : null,
      stops: JSON.stringify(stops.filter((s) => !stays(s))),
      ...(row.depot === 'in' ? { depot: 'in', warehouse_id: row.warehouse_id, goods: row.goods } : inOurDepot('out')),
    },
  }
}

const FROM: Readonly<Record<SplitOrderInput['mode'], readonly string[]>> = { transfer: ['requested', 'planned', 'in_transit'], share: ['requested'], return: ['in_transit', 'delivered'] }

export function legCommandHandlers(deps: LogisticsDeps) {
  const { t } = deps
  const split: CommandHandlerRegistration<SplitOrderInput, OrderDto> = {
    command: SplitOrder,
    access: PLAN,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const mode = (r.text('mode', { required: true, pattern: /^(transfer|share|return)$/ }) ?? '') as SplitOrderInput['mode']
      const moves = mode !== 'share'
      const day = { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }
      const place = r.text('place', { required: moves, max: 200 })
      const address = r.text('address', { max: 200 })
      const contact = r.text('contact', { max: 200 })
      const on = r.text('on', { required: moves, ...day })
      const departOn = r.text('departOn', day)
      if (on && departOn && departOn < on) r.issues.push({ path: 'departOn', message: __('varış gününden önce olamaz') })
      const warehouseId = r.text('warehouseId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') })
      const weightKg = r.text('weightKg', { max: 20, pattern: KILOS, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.')
      const pallets = r.int('pallets', { min: 0 })
      const goods = readGoods(r, (input as { goods?: unknown } | null)?.goods)
      r.done()
      const given = { place, address, contact, on, departOn, warehouseId, weightKg: Number(weightKg) ? weightKg : undefined, pallets, goods: goods.length ? goods : undefined }
      return { id, version, mode, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v)) }
    },
    async handle(input, ctx) {
      const before = await t.orders.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertLeaf(before)
      const parent = before.parent_id ? (await t.orders.findOne({ id: before.parent_id }))! : before
      if (!FROM[input.mode].includes(before.status) || parent.status === 'invoiced') throw new ConflictError(__('İş bu durumdayken bu şekilde bölünmez.'))
      const from = input.mode === 'return' ? (before.delivered_on ?? before.load_on) : before.load_on
      if (input.on && input.on < from) throw invalid('on', __('yükün önceki gününden önce olamaz'))
      plan(before, input) // Yanlış girdi hiçbir kaydı değiştirmeden reddedilir.
      await t.orders.updateVersioned({ id: before.id }, input.version, { updated_at: ctx.now().toISOString() })
      const whole = before.parent_id ? before : await toParent(deps, ctx, { ...before, version: input.version + 1 })
      const { first, second } = plan(whole, input)
      if (Object.keys(first).length) {
        await t.orders.update({ id: whole.id }, { ...first, updated_at: ctx.now().toISOString() })
        await syncDepot(deps, whole.id, whole)
      }
      const added = await addLeg(deps, ctx, whole, second)
      await spreadSale(deps, parent.id)
      ctx.audit.resource(RESOURCE, parent.id, orderChanges(parent, (await t.orders.findOne({ id: parent.id }))!))
      return toOrder((await t.orders.findOne({ id: added.id }))!)
    },
  }
  const merge: CommandHandlerRegistration<{ id: string; version: number }, OrderDto> = {
    command: MergeOrder,
    access: PLAN,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle({ id, version }, ctx) {
      const before = await t.orders.lockForUpdate({ id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      const legs = await legsOf(deps, id)
      if (!legs.length) throw new ConflictError(__('İş ayaklara bölünmemiş.'))
      if (legs.some((l) => l.status !== 'requested')) throw new ConflictError(__('Araç verilmiş ayak var; önce o ayağı araçtan çıkarın.'))
      for (const leg of legs) {
        await t.offers.update({ order_id: leg.id }, { order_id: id })
        await t.orders.delete({ id: leg.id })
      }
      const patch = { has_legs: 0, status: 'requested', cost: null, profit: null, updated_at: ctx.now().toISOString() }
      const after = { ...before, ...patch, version: await t.orders.updateVersioned({ id }, version, patch) }
      ctx.audit.resource(RESOURCE, id, orderChanges(before, after))
      return toOrder(after)
    },
  }
  const stop: CommandHandlerRegistration<{ id: string; version: number; index: number; result: DeliveryResult; deliveredTo?: string; note?: string }, OrderDto> = {
    command: DeliverStop,
    access: { permission: 'logistics.order.deliver' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const index = r.int('index', { required: true, min: 0 }) ?? 0
      const deliveredTo = r.text('deliveredTo', { max: 200 }) ?? ''
      const { result, note } = readResult(r, 'result', 'note')
      r.done()
      return { id, version, index, result, deliveredTo, note }
    },
    async handle({ id, version, index, result, deliveredTo = '', note = '' }, ctx) {
      const before = await t.orders.lockForUpdate({ id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertLeaf(before)
      if (before.status !== 'in_transit') throw new ValidationError(__('Durak yalnızca yoldaki işte tamamlanır.'), [])
      const stops = stopsOf(before)
      const at = stops[index]
      if (!at) throw invalid('index', __('kayıt bulunamadı'))
      if (at.result) throw new ConflictError(__('{place} durağı zaten tamamlanmış.', { place: at.place }))
      stops[index] = { ...at, doneOn: localDate(ctx.now()), result, deliveredTo, note }
      const patch = { stops: JSON.stringify(stops), updated_at: ctx.now().toISOString() }
      const after = { ...before, ...patch, version: await t.orders.updateVersioned({ id }, version, patch) }
      await tellProblem(ctx, after, at.place, result, note)
      ctx.audit.resource(RESOURCE, id, orderChanges(before, after))
      return toOrder(after)
    },
  }
  return [split, merge, stop]
}

const PROBLEMS = {
  short: (x: Record<string, string>) => sourceText('{number} · {place} · Eksik: {note}', x),
  damaged: (x: Record<string, string>) => sourceText('{number} · {place} · Hasarlı: {note}', x),
  rejected: (x: Record<string, string>) => sourceText('{number} · {place} · Kabul edilmedi: {note}', x),
}

/** Eksik, hasarlı ya da kabul edilmeyen teslim işin sorumlusuna bildirilir. */
export async function tellProblem(ctx: HandlerContext, order: OrderRow, place: string, result: string | null, note: string): Promise<void> {
  if (!result || result === 'ok') return
  await ctx.notifications.notify([order.owner_id], {
    kind: 'logistics.delivery-problem',
    title: sourceText('Teslimatta sorun var'),
    body: PROBLEMS[result as keyof typeof PROBLEMS]({ number: order.number, place, note }),
    link: `/logistics/orders/${order.id}`,
    resource: { type: RESOURCE, id: order.id },
  })
}

export function legQueryHandlers(deps: LogisticsDeps) {
  const legs: QueryHandlerRegistration<{ id: string }, OrderDto[]> = {
    query: ListOrderLegs,
    access: { permission: 'logistics.order.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    handle: async ({ id }) => (await legsOf(deps, id)).map(toOrder),
  }
  return [legs]
}
