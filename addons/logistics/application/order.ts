/**
 * Taşıma işleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  TEXT_FORMATS,
  brokenRules,
  type RecordRule,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateOrder,
  DeleteOrder,
  GetOrder,
  ListOrders,
  PageOrders,
  UpdateOrder,
  ReleaseOrder,
  LoadOrder,
  DeliverOrder,
  InvoiceOrder,
  UninvoiceOrder,
  CancelOrder,
  OrderMachine,
  type OrderStatus,
  type OrderLoadType,
  type OrderBody,
  type OrderBox,
  type OrderLegKind,
  type DeliveryResult,
  type OrderCharge,
  type OrderDto,
  type OrderStopDto,
  type OrderDepot,
  type OrderGoodsLine,
  type OrderGoodsOwner,
  type OrderInput,
} from '../contracts/index.ts'

import type { RecordRules } from './rules.ts'

export type OrderRow = {
  id: string
  company_id: string
  number: string
  customer_id: string
  customer_ref: string
  sale_amount: string | null
  charges: string
  charges_total: string
  owner_id: string
  load_place: string
  load_address: string
  load_on: string
  load_time: string
  load_contact: string
  /** OrderStopDto listesi, JSON */
  stops: string
  unload_place: string
  unload_address: string
  unload_on: string | null
  unload_time: string
  receiver: string
  receiver_phone: string
  load_type: string
  cargo: string
  weight_kg: string | null
  pallets: number | null
  body: string | null
  box: string | null
  un_no: string
  tracking_token: string
  parent_id: string | null
  leg_no: number
  leg_kind: string | null
  has_legs: number
  depot: string | null
  warehouse_id: string | null
  goods_owner: string
  /** OrderGoodsLine listesi, JSON */
  goods: string
  depot_transfer_id: string | null
  depot_transfer_no: string
  trip_id: string | null
  cost: string | null
  profit: string | null
  delivered_on: string | null
  delivered_to: string
  delivery_result: string | null
  delivery_note: string
  pod_on: string | null
  invoice_id: string | null
  cancel_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.order.read' } as const
const CREATE = { permission: 'logistics.order.create' } as const
const UPDATE = { permission: 'logistics.order.update' } as const
const DELETE = { permission: 'logistics.order.delete' } as const
const RESOURCE = 'logistics.order'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const OrderSequence = translated({
  code: RESOURCE,
  pattern: 'TI-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Taşıma işi',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toOrder(r: OrderRow): OrderDto {
  return {
    id: r.id,
    number: r.number,
    customerId: r.customer_id,
    customerRef: r.customer_ref,
    saleAmount: r.sale_amount,
    charges: JSON.parse(r.charges) as OrderCharge[],
    chargesTotal: r.charges_total,
    ownerId: r.owner_id,
    loadPlace: r.load_place,
    loadAddress: r.load_address,
    loadOn: r.load_on,
    loadTime: r.load_time,
    loadContact: r.load_contact,
    stops: JSON.parse(r.stops) as OrderStopDto[],
    unloadPlace: r.unload_place,
    unloadAddress: r.unload_address,
    unloadOn: r.unload_on,
    unloadTime: r.unload_time,
    receiver: r.receiver,
    receiverPhone: r.receiver_phone,
    loadType: r.load_type as OrderLoadType,
    cargo: r.cargo,
    weightKg: r.weight_kg,
    pallets: r.pallets,
    body: r.body as OrderBody | null,
    box: r.box as OrderBox | null,
    unNo: r.un_no,
    trackingToken: r.tracking_token,
    parentId: r.parent_id,
    legNo: r.leg_no,
    legKind: r.leg_kind as OrderLegKind | null,
    hasLegs: r.has_legs === 1,
    depot: r.depot as OrderDepot | null,
    warehouseId: r.warehouse_id,
    goodsOwner: r.goods_owner as OrderGoodsOwner,
    goods: JSON.parse(r.goods) as OrderGoodsLine[],
    depotTransferId: r.depot_transfer_id,
    depotTransferNo: r.depot_transfer_no,
    tripId: r.trip_id,
    cost: r.cost,
    profit: r.profit,
    deliveredOn: r.delivered_on,
    deliveredTo: r.delivered_to,
    deliveryResult: r.delivery_result as DeliveryResult | null,
    deliveryNote: r.delivery_note,
    podOn: r.pod_on,
    invoiceId: r.invoice_id,
    cancelReason: r.cancel_reason,
    notes: r.notes,
    status: r.status as OrderStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const MAX_STOPS = 20
/** Ara durakları doğrular; hata yolu "stops.<sıra>.<alan>" biçimindedir. */
function readStops(r: InputReader, raw: unknown): OrderStopDto[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_STOPS) {
    r.issues.push({ path: 'stops', message: __('en çok {max} ara durak olabilir', { max: MAX_STOPS }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const s = new InputReader(item)
    const stop = {
      kind: (s.text('kind', { required: true, pattern: /^(load|unload)$/, patternMessage: __('listeden bir değer seçin') }) ?? '') as OrderStopDto['kind'],
      place: s.text('place', { required: true, max: 200 }) ?? '',
      address: s.text('address', { max: 200 }) ?? '',
      contact: s.text('contact', { max: 200 }) ?? '',
    }
    r.absorb(`stops.${i}`, s)
    return stop
  })
}

const MAX_GOODS = 100
const QTY = /^\d{1,12}([.,]\d{1,3})?$/
/** Depoya giren ya da depodan çıkan mallar; hata yolu "goods.<sıra>.<alan>" biçimindedir. */
export function readGoods(r: InputReader, raw: unknown): OrderGoodsLine[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_GOODS) {
    r.issues.push({ path: 'goods', message: __('en çok {max} mal satırı olabilir', { max: MAX_GOODS }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const s = new InputReader(item)
    const variantId = s.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
    const qty = s.text('qty', { required: true, max: 20, pattern: QTY, patternMessage: __('sıfırdan büyük, en çok 3 ondalıklı sayı') })?.replace(',', '.') ?? ''
    if (/^[0.]+$/.test(qty)) s.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalıklı sayı') })
    r.absorb(`goods.${i}`, s)
    return { variantId, qty }
  })
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOrderInput(r: InputReader, raw?: unknown): OrderInput {
  const stops = readStops(r, (raw as { stops?: unknown } | null | undefined)?.stops)
  const customerId = r.text('customerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const customerRef = r.text('customerRef', { max: 200 }) ?? ''
  const saleAmount = r.text('saleAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('saleAmount', saleAmount, { min: '0' })
  const ownerId = r.text('ownerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const loadPlace = r.text('loadPlace', { required: true, max: 200 }) ?? ''
  const loadAddress = r.text('loadAddress', { max: 200 }) ?? ''
  const loadOn = r.text('loadOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const loadTime = r.text('loadTime', { max: 200, pattern: TEXT_FORMATS.time.pattern, patternMessage: TEXT_FORMATS.time.message }) ?? ''
  const loadContact = r.text('loadContact', { max: 200 }) ?? ''
  const unloadPlace = r.text('unloadPlace', { required: true, max: 200 }) ?? ''
  const unloadAddress = r.text('unloadAddress', { max: 200 }) ?? ''
  const unloadOn = r.text('unloadOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const unloadTime = r.text('unloadTime', { max: 200, pattern: TEXT_FORMATS.time.pattern, patternMessage: TEXT_FORMATS.time.message }) ?? ''
  const receiver = r.text('receiver', { max: 200 }) ?? ''
  const receiverPhone = r.text('receiverPhone', { max: 200, pattern: TEXT_FORMATS.phone.pattern, patternMessage: TEXT_FORMATS.phone.message }) ?? ''
  const loadType = r.text('loadType', { required: true, pattern: /^(full|partial)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const cargo = r.text('cargo', { required: true, max: 200 }) ?? ''
  const weightKg = r.text('weightKg', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('weightKg', weightKg, { min: '0' })
  const pallets = r.int('pallets', { min: 0 })
  const body = r.text('body', { pattern: /^(van|pickup|truck|long_truck|semi|lowbed|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const box = (r.text('box', { pattern: /^(closed|curtain|open|reefer|tipper|tanker)$/, patternMessage: __('listeden bir değer seçin') }) || undefined) as OrderBox | undefined
  const unNo = r.text('unNo', { max: 4, pattern: /^\d{4}$/, patternMessage: __('dört haneli UN numarası') }) ?? ''
  const depot = (r.text('depot', { pattern: /^(in|out)$/, patternMessage: __('listeden bir değer seçin') }) || undefined) as OrderDepot | undefined
  const warehouseId = r.text('warehouseId', { required: !!depot, pattern: ID, patternMessage: __('listeden bir kayıt seçin') })
  const goodsOwner = (r.text('goodsOwner', { pattern: /^(customer|own)$/, patternMessage: __('listeden bir değer seçin') }) || 'customer') as OrderGoodsOwner
  const goods = depot ? readGoods(r, (raw as { goods?: unknown } | null | undefined)?.goods) : []
  if (depot && !goods.length && !r.issues.some((x) => x.path.startsWith('goods'))) r.issues.push({ path: 'goods', message: __('en az bir mal yazın') })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    customerId: customerId as string,
    customerRef,
    ...(saleAmount !== undefined ? { saleAmount } : {}),
    ownerId: ownerId as string,
    loadPlace,
    loadAddress,
    loadOn: loadOn as string,
    loadTime,
    loadContact,
    stops,
    unloadPlace,
    unloadAddress,
    ...(unloadOn !== undefined ? { unloadOn } : {}),
    unloadTime,
    receiver,
    receiverPhone,
    loadType: loadType as OrderLoadType,
    cargo,
    ...(weightKg !== undefined ? { weightKg } : {}),
    ...(pallets !== undefined ? { pallets } : {}),
    ...(body !== undefined ? { body: body as OrderBody } : {}),
    ...(box ? { box } : {}),
    unNo,
    ...(depot && warehouseId ? { depot, warehouseId, goodsOwner, goods } : {}),
    notes,
  }
}

const columnsOf = (input: OrderInput) => ({
    customer_id: input.customerId,
    customer_ref: input.customerRef ?? '',
    sale_amount: input.saleAmount ?? null,
    owner_id: input.ownerId,
    load_place: input.loadPlace,
    load_address: input.loadAddress ?? '',
    load_on: input.loadOn,
    load_time: input.loadTime ?? '',
    load_contact: input.loadContact ?? '',
    stops: JSON.stringify(input.stops ?? []),
    unload_place: input.unloadPlace,
    unload_address: input.unloadAddress ?? '',
    unload_on: input.unloadOn ?? null,
    unload_time: input.unloadTime ?? '',
    receiver: input.receiver ?? '',
    receiver_phone: input.receiverPhone ?? '',
    load_type: input.loadType,
    cargo: input.cargo,
    weight_kg: input.weightKg ?? null,
    pallets: input.pallets ?? null,
    body: input.body ?? null,
    box: input.box ?? null,
    un_no: input.unNo ?? '',
    depot: input.depot ?? null,
    warehouse_id: input.warehouseId ?? null,
    goods_owner: input.goodsOwner ?? 'customer',
    goods: JSON.stringify(input.goods ?? []),
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/order-refs.ts). */
export interface OrderRefs {
  customerId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: OrderRefs, input: OrderInput, before?: OrderRow, me?: string | null) {
  const links = [
    { path: 'customerId', value: input.customerId, old: before?.customer_id, find: refs.customerId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const orderChanges = (before: OrderRow, after: OrderRow) =>
  auditDiff({ ...toOrder(before) }, { ...toOrder(after) }, ['customerId', 'customerRef', 'saleAmount', 'charges', 'chargesTotal', 'ownerId', 'loadPlace', 'loadAddress', 'loadOn', 'loadTime', 'loadContact', 'stops', 'unloadPlace', 'unloadAddress', 'unloadOn', 'unloadTime', 'receiver', 'receiverPhone', 'loadType', 'cargo', 'weightKg', 'pallets', 'body', 'box', 'unNo', 'hasLegs', 'deliveryResult', 'deliveryNote', 'depot', 'warehouseId', 'goodsOwner', 'goods', 'depotTransferNo', 'tripId', 'cost', 'profit', 'deliveredOn', 'deliveredTo', 'podOn', 'invoiceId', 'cancelReason', 'notes', 'status'])

/** Kaydederken denetlenen kontroller; karşılaştırılan değerlerden biri boşsa kontrol atlanır. */
const CHECKS: ReadonlyArray<RecordRule<keyof OrderRow>> = translated([
  { column: 'unload_on', path: 'unloadOn', op: 'gte', other: 'load_on', message: 'Teslim günü Yükleme günü tarihinden önce olamaz.' },
])
function assertChecks(row: OrderRow, ctx: HandlerContext) {
  const issues = brokenRules(CHECKS, row, { today: localDate(ctx.now()), skipBlank: true })
  if (issues.length) throw new ValidationError(issues.map((i) => i.message).join(' '), issues)
}

const statusLabel = (id: string) => OrderMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: OrderRow) {
  if (!(OrderMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: OrderRow) {
  if (row.status !== OrderMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(OrderMachine.initial), status: statusLabel(row.status) }), [])
}

/** Teslimin sonucu; tam değilse ne olduğu yazılır. */
export function readResult(r: InputReader, resultPath: string, notePath: string): { result: DeliveryResult; note: string } {
  const result = (r.text(resultPath, { pattern: /^(ok|short|damaged|rejected)$/, patternMessage: __('listeden bir değer seçin') }) || 'ok') as DeliveryResult
  return { result, note: r.text(notePath, { required: result !== 'ok', max: 500 }) ?? '' }
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof OrderMachine.transitions)[number]['id'], (r: InputReader) => Partial<OrderRow>>> = {
  'deliver': (r) => {
    const deliveredOn = r.text('deliveredOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
    const deliveredTo = r.text('deliveredTo', { max: 200 }) ?? ''
    const { result, note } = readResult(r, 'deliveryResult', 'deliveryNote')
    return {
      delivered_on: deliveredOn as string,
      delivery_result: result,
      delivery_note: note,
      ...(r.has('deliveredTo') ? { delivered_to: deliveredTo } : {}),
    }
  },
  'cancel': (r) => {
    const cancelReason = r.text('cancelReason', { required: true, max: 200 }) ?? ''
    return {
      cancel_reason: cancelReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<OrderRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<OrderRow>,
  command: CommandHandlerRegistration<StepInput, OrderDto>['command'],
  id: (typeof OrderMachine.transitions)[number]['id'],
  rules: RecordRules<OrderInput, OrderRow>
): CommandHandlerRegistration<StepInput, OrderDto> {
  const step = OrderMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `logistics.order.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...input.asked, ...(await rules.step?.(id, before, ctx, input.asked ?? {})), status: step.to, updated_at: ctx.now().toISOString() }
      assertChecks({ ...before, ...patch }, ctx)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: OrderRow = { ...before, ...patch, version }
      Object.assign(after, await rules.stepped?.(id, after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, orderChanges(before, after))
      return toOrder(after)
    },
  }
}

export function orderQueryHandlers(table: ScopedTable<OrderRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OrderDto[]> = {
    query: ListOrders,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['load_on', 'desc']] })).map(toOrder)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<OrderDto>> = {
    query: PageOrders,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { where: { parent_id: null }, views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(OrderMachine) } }] }, orderBy: [['load_on', 'desc']] },
        grid,
        { number: 'number', customerId: 'customer_id', loadPlace: 'load_place', unloadPlace: 'unload_place', cargo: 'cargo', tripId: 'trip_id' }
      )
      return { ...found, rows: found.rows.map(toOrder) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, OrderDto> = {
    query: GetOrder,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      return toOrder(row)
    },
  }
  return [list, page, get]
}

export function orderCommandHandlers(table: ScopedTable<OrderRow>, refs: OrderRefs, rules: RecordRules<OrderInput, OrderRow> = {}) {
  const create: CommandHandlerRegistration<OrderInput, OrderDto> = {
    command: CreateOrder,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readOrderInput(r, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: OrderRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(OrderSequence.code),
        ...columnsOf(input),
        depot_transfer_id: null,
        depot_transfer_no: '',
        charges: '[]',
        charges_total: '0',
        trip_id: null,
        cost: null,
        profit: null,
        delivered_on: null,
        delivered_to: '',
        delivery_result: null,
        delivery_note: '',
        parent_id: null,
        leg_no: 0,
        leg_kind: null,
        has_legs: 0,
        pod_on: null,
        tracking_token: '',
        invoice_id: null,
        cancel_reason: '',
        status: OrderMachine.initial,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      assertChecks(row, ctx)
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toOrder(row)
    },
  }

  const update: CommandHandlerRegistration<OrderInput & { id: string; version: number }, OrderDto> = {
    command: UpdateOrder,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readOrderInput(r, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), updated_at: ctx.now().toISOString() }
      assertChecks({ ...before, ...patch }, ctx)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: OrderRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, orderChanges(before, after))
      return toOrder(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteOrder,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertDeletable(row)
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, ReleaseOrder, 'release', rules), transition(table, LoadOrder, 'load', rules), transition(table, DeliverOrder, 'deliver', rules), transition(table, InvoiceOrder, 'invoice', rules), transition(table, UninvoiceOrder, 'uninvoice', rules), transition(table, CancelOrder, 'cancel', rules)]
}
