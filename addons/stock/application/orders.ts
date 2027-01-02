/**
 * Üst modüllerin stoka verdiği komutlar (Modül Kitapçığı stock, "Sözleşmeler"): sevk ve kabul
 * emri, kaynağa göre iptal, rezervasyon. Aynı kaynak için açık emir varsa ikinci emir açılmaz
 * (kabul 7); bus düzeyindeki idempotency anahtarı da aynı komutun tekrarını engeller.
 */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import {
  CancelTransferBySource,
  CreateDeliveryOrder,
  CreateReceiptOrder,
  RescheduleTransferBySource,
  ReleaseReservation,
  ReserveStock,
  TransferCancelledV1,
  type DeliveryOrderInput,
  type OrderLineInput,
  type OrderResult,
  type ReceiptOrderInput,
  type RescheduleInput,
  type SourceRef,
  type TransferType,
} from '../contracts/index.ts'
import { COST, QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { ORDER_REQUEST, type StockDeps } from './deps.ts'
import { reserve } from './reservations.ts'
import type { TransferRow, WarehouseRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { locationMap } from './stock-queries.ts'
import { createTransfer, quarantineOf, releaseTransfer, reserveLines, setStatus, toDto, validateTransfer } from './transfers.ts'

type Ctx = HandlerContext
const DATE = /^\d{4}-\d{2}-\d{2}$/
const OPEN = new Set(['draft', 'waiting', 'ready'])

function readSourceRef(r: InputReader, input: unknown): SourceRef {
  const sr = new InputReader((input as { source?: unknown })?.source ?? {})
  const type = sr.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? ''
  const id = sr.text('id', { required: true, max: 64 }) ?? ''
  const no = sr.text('no', { max: 60 }) ?? ''
  for (const i of sr.issues) r.issues.push({ path: `source.${i.path}`, message: i.message })
  return { type, id, no }
}

function readOrderLines(r: InputReader, input: unknown): OrderLineInput[] {
  const raw = (input as { lines?: unknown })?.lines
  if (!Array.isArray(raw) || !raw.length) {
    r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
    return []
  }
  return raw.map((x, i) => {
    const lr = new InputReader(x ?? {})
    const sourceLineId = lr.text('sourceLineId', { required: true, max: 64 }) ?? ''
    const variantId = lr.text('variantId', { required: true, pattern: ID }) ?? ''
    const qty = lr.text('qty', { required: true }) ?? ''
    if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
    const uomCode = lr.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/ })
    const unitCost = lr.text('unitCost')
    if (unitCost && !isDecimal(unitCost, COST)) lr.issues.push({ path: 'unitCost', message: __('en çok 4 ondalık') })
    const quarantine = lr.bool('quarantine') ?? false
    const lots = readLots(lr, x)
    for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
    return { sourceLineId, variantId, qty, ...(uomCode ? { uomCode } : {}), ...(unitCost ? { unitCost } : {}), ...(quarantine ? { quarantine } : {}), ...(lots.length ? { lots } : {}) }
  })
}

function readLots(r: InputReader, line: unknown): Array<{ code: string; qty: string }> {
  const raw = (line as { lots?: unknown } | null)?.lots
  if (!Array.isArray(raw)) return []
  return raw.map((x, i) => {
    const lr = new InputReader(x ?? {})
    const code = lr.text('code', { required: true, max: 60 })?.trim() ?? ''
    const qty = lr.text('qty', { required: true }) ?? ''
    if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
    for (const issue of lr.issues) r.issues.push({ path: `lots.${i}.${issue.path}`, message: issue.message })
    return { code, qty }
  })
}

function readOrder(input: unknown, receipt: boolean) {
  const r = new InputReader(input)
  const source = readSourceRef(r, input)
  const lines = readOrderLines(r, input)
  const warehouseId = r.text('warehouseId', { pattern: ID })
  const partnerId = r.text('partnerId', { pattern: ID })
  const ownerId = r.text('ownerId', { pattern: ID })
  const deliveryAddress = r.text('deliveryAddress', { max: 2000 })
  const vehiclePlate = r.text('vehiclePlate', { max: 120 })
  const driverName = r.text('driverName', { max: 120 })
  const date = r.text('date', { required: true, pattern: DATE }) ?? ''
  const remainder = r.bool('remainder')
  const fromQuarantine = receipt ? undefined : r.bool('fromQuarantine')
  const complete = r.bool('complete') ?? false
  const allowNegative = r.bool('allowNegative') ?? false
  const kinds: readonly string[] = receipt ? ['receipt', 'return_in'] : ['delivery', 'return_out']
  const kind = r.text('kind') ?? kinds[0]!
  if (!kinds.includes(kind)) r.issues.push({ path: 'kind', message: kinds.join(' ya da ') })
  if (fromQuarantine && kind !== 'return_out') r.issues.push({ path: 'fromQuarantine', message: __('yalnızca tedarikçiye iadede') })
  r.done()
  return {
    source,
    lines,
    date,
    ...(warehouseId ? { warehouseId } : {}),
    ...(partnerId ? { partnerId } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(deliveryAddress ? { deliveryAddress } : {}),
    ...(vehiclePlate ? { vehiclePlate } : {}),
    ...(driverName ? { driverName } : {}),
    ...(remainder ? { remainder } : {}),
    ...(complete ? { complete } : {}),
    ...(allowNegative ? { allowNegative } : {}),
    ...(fromQuarantine ? { fromQuarantine } : {}),
    kind: kind as TransferType,
  }
}

/** Verilen ya da ilk etkin ana depo. */
async function warehouseFor(deps: StockDeps, id?: string): Promise<WarehouseRow> {
  const all = (await deps.t.warehouses.find({ is_active: 1 }, { orderBy: [['code', 'asc']] }))
  const w = id ? all.find((x) => x.id === id) : (all.find((x) => x.type === 'main') ?? all[0])
  if (!w) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'warehouseId', message: id ? __('depo bulunamadı ya da pasif') : __('stok modülünde etkin depo tanımlı değil') }])
  return w
}

async function existingFor(
  deps: StockDeps,
  source: SourceRef,
  type: TransferType,
  remainder: boolean
): Promise<TransferRow | undefined> {
  return (await deps.t.transfers.find({ source_type: source.type, source_id: source.id, type })).find((t) =>
    remainder ? OPEN.has(t.status) && !t.return_of_id : t.status !== 'cancelled' && !t.backorder_of_id && !t.return_of_id
  )
}

/** Stoklu satırları ayırır; diğerleri kaynak belgeye geri bildirilir. */
export async function split<L extends { readonly variantId: string; readonly sourceLineId: string }>(deps: StockDeps, lines: readonly L[]) {
  const stocked: L[] = []
  const skipped: string[] = []
  for (const l of lines) {
    const p = await deps.catalog.product(l.variantId)
    if (p && p.type === 'stockable') stocked.push(l)
    else if (p) skipped.push(l.sourceLineId)
    else throw new ValidationError(__('Geçersiz girdi'), [{ path: 'lines', message: __('ürün bulunamadı: {variantId}', { variantId: l.variantId }) }])
  }
  return { stocked, skipped }
}

async function openOrder(
  deps: StockDeps,
  ctx: Ctx,
  type: TransferType,
  input: Omit<DeliveryOrderInput, 'kind'> | Omit<ReceiptOrderInput, 'kind'>
): Promise<OrderResult> {
  const { stocked, skipped } = await split(deps, input.lines)
  const prior = await existingFor(deps, input.source, type, input.remainder === true)
  if (prior) return { transfer: await toDto(deps, prior), skippedLineIds: skipped, existing: true }
  if (!stocked.length) return { transfer: null, skippedLineIds: skipped, existing: false }
  const w = await warehouseFor(deps, input.warehouseId)
  const incoming = type === 'receipt' || type === 'return_in'
  const quarantine = incoming && stocked.some((l) => l.quarantine) ? await quarantineOf(deps, ctx, w) : undefined
  // Sevk emri açılınca kaynağın ön rezervasyonu çözülür; emir kendi rezervasyonunu yapar.
  if (type === 'delivery') await releaseUnbound(deps, ctx, input.source)
  const row = await createTransfer(deps, ctx, {
    type,
    warehouseId: w.id,
    ...(input.partnerId ? { partnerId: input.partnerId } : {}),
    ...(input.ownerId ? { ownerId: input.ownerId } : {}),
    ...(input.vehiclePlate ? { vehiclePlate: input.vehiclePlate } : {}),
    ...(input.driverName ? { driverName: input.driverName } : {}),
    ...('deliveryAddress' in input && input.deliveryAddress ? { deliveryAddress: input.deliveryAddress } : {}),
    ...('fromQuarantine' in input && input.fromQuarantine ? { fromLocationId: (await quarantineOf(deps, ctx, w)).id } : {}),
    scheduledDate: input.date,
    source: input.source,
    lines: stocked.map((l) => ({
      variantId: l.variantId,
      qty: l.qty,
      sourceLineId: l.sourceLineId,
      ...(l.uomCode ? { uomCode: l.uomCode } : {}),
      ...(l.unitCost ? { unitCost: l.unitCost } : {}),
      ...(quarantine && l.quarantine ? { toLocationId: quarantine.id } : {}),
    })),
  })
  const s = await loadSettings(deps)
  const confirmed = await setStatus(deps, ctx, row, await reserveLines(deps, ctx, s, row))
  if (!input.complete) return { transfer: await toDto(deps, confirmed), skippedLineIds: skipped, existing: false }
  const lots = new Map(stocked.map((l) => [l.sourceLineId, l.lots]))
  const { transfer } = await validateTransfer(deps, ctx, {
    id: confirmed.id,
    date: input.date,
    allowNegative: input.allowNegative === true,
    lines: (await deps.t.transferLines.find({ transfer_id: confirmed.id })).map((l) => ({
      lineId: l.id,
      qtyDone: l.qty_demand,
      ...(lots.get(l.source_line_id)?.length ? { lots: lots.get(l.source_line_id)! } : {}),
    })),
  })
  return { transfer: await toDto(deps, transfer), skippedLineIds: skipped, existing: false }
}

export function orderCommandHandlers(deps: StockDeps) {
  const delivery: CommandHandlerRegistration<DeliveryOrderInput, OrderResult> = {
    command: CreateDeliveryOrder,
    access: ORDER_REQUEST,
    validate: (input) => readOrder(input, false) as DeliveryOrderInput,
    handle: (input, ctx) => openOrder(deps, ctx, input.kind ?? 'delivery', input),
  }
  const receipt: CommandHandlerRegistration<ReceiptOrderInput, OrderResult> = {
    command: CreateReceiptOrder,
    access: ORDER_REQUEST,
    validate: (input) => readOrder(input, true) as ReceiptOrderInput,
    handle: (input, ctx) => openOrder(deps, ctx, input.kind ?? 'receipt', input),
  }
  const reschedule: CommandHandlerRegistration<RescheduleInput, { updated: number }> = {
    command: RescheduleTransferBySource,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSourceRef(r, input)
      const date = r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const texts = { vehiclePlate: r.text('vehiclePlate', { max: 120 }), driverName: r.text('driverName', { max: 120 }), deliveryAddress: r.text('deliveryAddress', { max: 2000 }) }
      const given = Object.fromEntries(Object.entries(texts).filter(([name]) => r.has(name)).map(([name, v]) => [name, v ?? '']))
      r.done()
      return { source, date, ...given }
    },
    async handle(input, ctx) {
      let updated = 0
      const wanted: Partial<TransferRow> = {
        scheduled_date: input.date,
        ...(input.vehiclePlate === undefined ? {} : { vehicle_plate: input.vehiclePlate }),
        ...(input.driverName === undefined ? {} : { driver_name: input.driverName }),
        ...(input.deliveryAddress === undefined ? {} : { delivery_address: input.deliveryAddress }),
      }
      for (const t of await deps.t.transfers.find({ source_type: input.source.type, source_id: input.source.id })) {
        if (!OPEN.has(t.status) || t.return_of_id || Object.entries(wanted).every(([k, v]) => t[k as keyof TransferRow] === v)) continue
        await deps.t.transfers.updateVersioned({ id: t.id }, t.version, { ...wanted, updated_at: ctx.now().toISOString() })
        ctx.audit.resource('stock.transfer', t.id, { scheduledDate: { before: t.scheduled_date, after: input.date } })
        updated++
      }
      return { updated }
    },
  }
  const cancel: CommandHandlerRegistration<{ source: SourceRef }, { cancelled: number; completed: number }> = {
    command: CancelTransferBySource,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSourceRef(r, input)
      r.done()
      return { source }
    },
    async handle(input, ctx) {
      await releaseUnbound(deps, ctx, input.source)
      let cancelled = 0
      const all = await deps.t.transfers.find({ source_type: input.source.type, source_id: input.source.id })
      const returned = new Set(all.flatMap((t) => (t.return_of_id && t.status === 'done' ? [t.return_of_id] : [])))
      for (const t of all) {
        // Açık iade kabulü siparişin kalan miktarı değildir; belge kapansa da mal geri alınır.
        if (!OPEN.has(t.status) || t.return_of_id) continue
        await releaseTransfer(deps, ctx, t)
        await setStatus(deps, ctx, t, 'cancelled')
        ctx.publish(TransferCancelledV1, { transferId: t.id, transferNo: t.number, type: t.type, sourceType: t.source_type, sourceId: t.source_id })
        cancelled++
      }
      return { cancelled, completed: all.filter((t) => t.status === 'done' && !t.return_of_id && !returned.has(t.id)).length }
    },
  }
  const reserveStock: CommandHandlerRegistration<
    { readonly source: SourceRef; readonly warehouseId?: string; readonly lines: readonly OrderLineInput[] },
    { readonly lines: ReadonlyArray<{ readonly sourceLineId: string; readonly reserved: string }> }
  > = {
    command: ReserveStock,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSourceRef(r, input)
      const lines = readOrderLines(r, input)
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { source, lines, ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const w = await warehouseFor(deps, input.warehouseId)
      const all = await locationMap(deps)
      const s = await loadSettings(deps)
      const out: Array<{ sourceLineId: string; reserved: string }> = []
      for (const l of input.lines) {
        const p = await deps.catalog.product(l.variantId)
        if (!p || p.type !== 'stockable') {
          out.push({ sourceLineId: l.sourceLineId, reserved: format(0n, QTY) })
          continue
        }
        const qty = l.uomCode && l.uomCode !== p.uomCode ? await deps.catalog.convert(l.variantId, l.qty, l.uomCode, p.uomCode) : l.qty
        const got = await reserve(deps, ctx, s, all, {
          variantId: l.variantId,
          from: all.get(w.stock_location_id)!,
          ownerId: null,
          qty: parse(qty, QTY),
          sourceType: input.source.type,
          sourceId: input.source.id,
          sourceLineId: l.sourceLineId,
          transferLineId: null,
        })
        out.push({ sourceLineId: l.sourceLineId, reserved: format(got, QTY) })
      }
      return { lines: out }
    },
  }
  const releaseStock: CommandHandlerRegistration<{ source: SourceRef }, { released: number }> = {
    command: ReleaseReservation,
    access: ORDER_REQUEST,
    validate: cancel.validate!,
    handle: async (input, ctx) => ({ released: await releaseUnbound(deps, ctx, input.source) }),
  }
  return [delivery, receipt, reschedule, cancel, reserveStock, releaseStock]
}

/** Kaynağın (verilirse yalnızca seçilen satırlarının) emre bağlanmamış rezervasyonlarını çözer; emre bağlı olanlar emirle yaşar. */
export async function releaseUnbound(deps: StockDeps, ctx: Ctx, source: SourceRef, lineIds?: ReadonlySet<string>): Promise<number> {
  const rows = (await deps.t.reservations.find({ source_type: source.type, source_id: source.id, status: 'active' })).filter((r) => !r.transfer_line_id && (!lineIds || lineIds.has(r.source_line_id)))
  const now = ctx.now().toISOString()
  for (const r of rows) {
    const q = await deps.t.quants.findOne({ variant_id: r.variant_id, location_id: r.location_id, lot_id: r.lot_id, owner_id: r.owner_id })
    if (q) {
      const left = parse(q.reserved_qty, QTY) - parse(r.qty, QTY)
      await deps.t.quants.update({ id: q.id }, { reserved_qty: format(left < 0n ? 0n : left, QTY), updated_at: now })
    }
    await deps.t.reservations.update({ id: r.id }, { status: 'released', updated_at: now })
  }
  return rows.length
}
