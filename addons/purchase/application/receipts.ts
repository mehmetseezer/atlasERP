/**
 * Mal kabul (Modül Kitapçığı 15.3, 15.6 iş kuralları 4, 5): sipariş onaylanınca stock kuruluysa
 * mal kabul emri açılır; kabul miktarı `stock.receipt-done.v1` olayından, stock kurulu değilse elle
 * gelir. Her kaynak belge × satır tek hareket kaydıdır; aynı belge yeniden gelirse miktar üzerine
 * yazılır. Satır miktarları hareketlerden yeniden hesaplanır.
 */
import { DomainError, Money, NotFoundError, ValidationError, convertMoney, divideRounded, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, defineCommand, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { RecordManualReceipt, RequestOrderReceipt, type ManualReceiptInput } from '../contracts/index.ts'
import { dueDate } from '../domain/progress.ts'
import {
  billStatusOf,
  parsePercent,
  qty,
  qtyText,
  receiptLimit,
  receiptStatusOf,
  sumQty,
  waivedQty,
} from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, ORDER_RESOURCE, O_RECORD, today, type PurchaseDeps } from './deps.ts'
import { assertStatus, loadOrder, orderLines, type OrderHooks } from './orders.ts'
import { notifyArrivals } from './requisitions.ts'
import type { MoveRow, OrderLineRow, OrderRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { refreshScoresForOrder } from './scores.ts'

type Ctx = Omit<HandlerContext, 'publish'>
export const SOURCE = 'purchase.order'
const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/

/** Stoktan gelen kabul (bkz. adapters/inbound): satır miktarı sipariş satırının biriminde sayılır. */
export interface InboundReceipt {
  readonly sourceType: string
  readonly orderId: string
  readonly documentId: string
  readonly documentNo: string
  readonly lines: ReadonlyArray<{ readonly lineId: string; readonly qty: string }>
}

/** İç komut: stock.receipt-done.v1 olayını siparişe işler (yalnızca olay tüketicisi çağırır). */
export const RecordStockReceipt = defineCommand<InboundReceipt, void>('purchase.record-stock-receipt.v1')

/** Satırın iskonto sonrası birim maliyeti, yerel para biriminde (ölçek 4): stok maliyetine girer. */
export function unitCostLocal(
  o: Pick<OrderRow, 'currency_code' | 'rate'>,
  l: Pick<OrderLineRow, 'line_subtotal' | 'qty_ordered'>
): string {
  const net = Money.parse(l.line_subtotal, o.currency_code)
  const local = o.currency_code === LOCAL_CURRENCY ? net : convertMoney(net, o.rate, LOCAL_CURRENCY)
  const minor = BigInt(local.amount)
  const q = qty(l.qty_ordered)
  if (q.isZero()) return '0'
  // tutar (ölçek 2) → birim maliyet (ölçek 4): × 10^2, miktar ölçeği × 10^3
  const scaled = divideRounded(minor * 100n * 1000n, BigInt(q.rescale(3).value), 'half-up')
  const int = scaled / 10000n
  const frac = (scaled % 10000n).toString().padStart(4, '0')
  return `${int}.${frac}`
}

export async function upsertMove(
  deps: PurchaseDeps,
  ctx: Ctx,
  move: Omit<MoveRow, 'id' | 'company_id' | 'is_cancelled' | 'created_at' | 'updated_at' | 'unit_price' | 'rate' | 'stock_cost'> & {
    unit_price?: string
    rate?: string
  }
): Promise<void> {
  const now = ctx.now().toISOString()
  const existing = await deps.t.moves.findOne({
    kind: move.kind,
    source_id: move.source_id,
    order_line_id: move.order_line_id,
  })
  if (existing)
    await deps.t.moves.update(
      { id: existing.id },
      {
        qty: move.qty,
        source_no: move.source_no,
        unit_price: move.unit_price ?? existing.unit_price,
        rate: move.rate ?? existing.rate,
        is_cancelled: 0,
        updated_at: now,
      }
    )
  else
    await deps.t.moves.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      ...move,
      unit_price: move.unit_price ?? '',
      rate: move.rate ?? '',
      stock_cost: '',
      is_cancelled: 0,
      created_at: now,
      updated_at: now,
    })
}

const sumMoves = (moves: readonly MoveRow[], lineId: string, kind: MoveRow['kind']) =>
  sumQty(moves.filter((m) => m.order_line_id === lineId && m.kind === kind && !m.is_cancelled).map((m) => m.qty))

/**
 * Sipariş satırlarının kabul, fatura ve iade miktarlarını kaynaklardan yeniden hesaplar ve
 * durumları günceller (iş kuralı 5: kabul toleransı). Kabul tamamlanır ve fatura da tamamsa (ya
 * da finance kurulu değilse) onaylı sipariş tamamlanır.
 */
export async function recompute(
  deps: PurchaseDeps,
  ctx: Ctx,
  orderId: string,
  options: { readonly strictTolerance?: boolean } = {}
): Promise<void> {
  const strict = options.strictTolerance ?? true
  const overTolerance: string[] = []
  const o = await deps.t.orders.lockForUpdate({ id: orderId })
  if (!o) throw new NotFoundError(__('Satın alma siparişi bulunamadı.'))
  const [lines, moves, credits, settings, returns] = await Promise.all([
    orderLines(deps, orderId),
    deps.t.moves.find({ order_id: orderId }),
    deps.t.credits.find({ order_id: orderId, is_cancelled: 0 }),
    loadSettings(deps),
    deps.t.returns.find({ order_id: orderId, status: 'confirmed' }),
  ])
  const returnLines = returns.length
    ? (await deps.t.returnLines.find({})).filter((r) => returns.some((x) => x.id === r.return_id))
    : []
  const tolerance = parsePercent(settings.receipt_tolerance) ?? parsePercent('0')!
  const updated: OrderLineRow[] = []
  const arrived: OrderLineRow[] = []
  for (const l of lines) {
    const received = sumMoves(moves, l.id, 'receipt')
    const billed = sumMoves(moves, l.id, 'bill')
    const returned = sumQty(returnLines.filter((r) => r.order_line_id === l.id).map((r) => r.qty))
    const waived = waivedQty(returned, sumQty(credits.filter((c) => c.order_line_id === l.id).map((c) => c.qty)))
    const limit = receiptLimit(l.qty_ordered, tolerance)
    if (qty(received).compare(qty(limit)) > 0) {
      const message = __('{number} satır {sequence}: kabul edilen {received}, sipariş {qty_ordered}; kabul toleransı (%{receipt_tolerance}) aşılıyor.', { number: o.number, sequence: l.sequence, received, qty_ordered: l.qty_ordered, receipt_tolerance: settings.receipt_tolerance })
      // Depoda fiilen kabul edilmiş mal geri alınamaz: stoktan gelen kabul kaydedilir, uyarı düşülür.
      if (strict) throw new DomainError(message)
      overTolerance.push(message)
    }
    if (qty(returned).compare(qty(received)) > 0)
      throw new DomainError(
        __('{number} satır {sequence}: iade {returned}, kabul edilen {received} miktarını aşıyor.', { number: o.number, sequence: l.sequence, returned, received })
      )
    const row = { ...l, qty_received: received, qty_billed: billed, qty_returned: returned, qty_waived: waived }
    if (
      received !== l.qty_received ||
      billed !== l.qty_billed ||
      returned !== l.qty_returned ||
      waived !== l.qty_waived
    )
      await deps.t.orderLines.update(
        { id: l.id },
        { qty_received: received, qty_billed: billed, qty_returned: returned, qty_waived: waived }
      )
    updated.push(row)
    if (qty(received).compare(qty(l.qty_received)) > 0) arrived.push(row)
  }
  const asReceivable = updated.map((l) => ({
    qtyOrdered: l.qty_ordered,
    qtyReceived: l.qty_received,
    qtyBilled: l.qty_billed,
    qtyWaived: l.qty_waived,
  }))
  const receipt = receiptStatusOf(asReceivable)
  const bill = billStatusOf(asReceivable, o.bill_policy)
  const finished = o.status === 'confirmed' && receipt === 'full' && (bill === 'full' || !deps.modules.has('finance'))
  // Fatura iptal edilince tamamlanmış sipariş yeniden açılır: yerine gelecek fatura beklenir.
  const reopened = o.status === 'done' && o.bill_status === 'full' && bill !== 'full'
  await deps.t.orders.updateVersioned({ id: o.id }, o.version, {
    receipt_status: receipt,
    bill_status: bill,
    ...(finished ? { status: 'done' as const } : reopened ? { status: 'confirmed' as const } : {}),
    updated_at: ctx.now().toISOString(),
  })
  for (const message of overTolerance) await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Uyarı: {message}', { message }))
  if (finished) {
    await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Kabul tamamlandı; sipariş tamamlandı.'))
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'done' } })
  }
  if (reopened) {
    await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Faturalanan miktar azaldı; sipariş yeniden açıldı.'))
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'confirmed' } })
  }
  await notifyArrivals(deps, ctx, arrived)
  // Tedarikçi değerlendirme okuma modeli: siparişin değdiği dönemler yenilenir.
  await refreshScoresForOrder(deps, ctx, o.id)
}

/** Sipariş satırları için stokta mal kabul emri açar; stoklu olmayan satırlar kabul edilmiş sayılır. Emir numarasını döner. */
async function openReceipt(
  deps: PurchaseDeps,
  ctx: Ctx,
  o: OrderRow,
  lines: ReadonlyArray<OrderLineRow & { readonly qty_open: string }>,
  remainder: boolean
): Promise<string | null> {
  const r = await deps.warehouses.receive({
    orderId: o.id,
    orderNo: o.number,
    supplierId: o.supplier_id,
    warehouseId: o.warehouse_id,
    date: dueDate(o) || today(ctx),
    ...(remainder ? { remainder } : {}),
    lines: lines.map((l) => ({
      lineId: l.id,
      variantId: l.variant_id,
      qty: l.qty_open,
      uomCode: l.uom_code,
      unitCost: unitCostLocal(o, l),
    })),
  })
  if (r.transferNo && !r.existing) await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Mal kabul emri {transferNo} açıldı.', { transferNo: r.transferNo }))
  if (!r.skippedLineIds.length) return r.transferNo
  // Stoklu olmayan satırlar (hizmet, sarf) kabul adımı olmadan kabul edilmiş sayılır.
  // Fason hizmet, iş fasondan teslim alındıkça kabul edilir (subcontracts.ts).
  const subcontracted = new Set((await deps.t.subcontracts.find({ order_id: o.id })).map((s) => s.variant_id))
  const skipped = new Set(r.skippedLineIds)
  for (const l of lines.filter((x) => skipped.has(x.id) && !subcontracted.has(x.variant_id)))
    await upsertMove(deps, ctx, {
      order_id: o.id,
      order_line_id: l.id,
      kind: 'receipt',
      source_type: 'purchase.non-stock',
      source_id: o.id,
      source_no: o.number,
      qty: l.qty_ordered,
    })
  await recompute(deps, ctx, o.id)
  return r.transferNo
}

/** Onay, iptal ve kapatma sonrası stok adımları (iş kuralı 4). */
export function receiptHooks(): OrderHooks {
  return {
    async confirmed(deps, ctx, o, lines) {
      if (!deps.modules.has('stock') || lines.length === 0) return
      const settings = await loadSettings(deps)
      if (!settings.receipt_on_confirm) return
      await openReceipt(deps, ctx, o, lines.map((l) => ({ ...l, qty_open: l.qty_ordered })), false)
    },
    async cancelled(deps, ctx, o) {
      if (o.status !== 'draft' && deps.modules.has('stock')) await deps.warehouses.cancel(SOURCE, o.id)
    },
    // Kapatılan siparişte gelmeyecek miktarın açık kabul emri iptal edilir.
    async closed(deps, ctx, o) {
      if (!deps.modules.has('stock')) return
      const n = await deps.warehouses.cancel(SOURCE, o.id)
      if (n) await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş kapatıldı; {value} açık mal kabul emri iptal edildi.', { value: n }))
    },
  }
}

const MANUAL = { permission: 'purchase.order.receive' } as const

export function receiptCommandHandlers(deps: PurchaseDeps) {
  const manual: CommandHandlerRegistration<ManualReceiptInput, void> = {
    command: RecordManualReceipt,
    access: MANUAL,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const documentNo = r.text('documentNo', { max: 40 })
      const raw = (input as { lines?: unknown } | null)?.lines
      const lines: Array<{ lineId: string; qty: string }> = []
      if (!Array.isArray(raw) || raw.length === 0) r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
      else
        for (const [i, item] of raw.entries()) {
          const l = new InputReader(item)
          const lineId = l.text('lineId', { required: true, pattern: ID }) ?? ''
          const q =
            l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
          r.absorb(`lines.${i}`, l)
          lines.push({ lineId, qty: q.replace(',', '.') })
        }
      r.done()
      return { id, version, ...(date ? { date } : {}), ...(documentNo ? { documentNo } : {}), lines }
    },
    async handle(input, ctx) {
      if (deps.modules.has('stock'))
        throw new ValidationError(__('Stok modülü kurulu: mal kabulü stok ekranındaki mal kabul emrinden yapılır.'), [])
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(['confirmed'], o.status, __('Yalnızca onaylı siparişe mal kabulü işlenir.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { updated_at: ctx.now().toISOString() })
      const lines = new Map((await orderLines(deps, o.id)).map((l) => [l.id, l]))
      const count = await deps.t.moves.count({ order_id: o.id, kind: 'receipt', source_type: 'purchase.manual' })
      const documentId = ctx.newId()
      const documentNo = input.documentNo || `${o.number}/K${count + 1}`
      const nonZero = input.lines.filter((l) => !qty(l.qty).isZero())
      if (!nonZero.length) throw new ValidationError(__('Kabul miktarı girilmedi.'), [])
      for (const l of nonZero) {
        if (!lines.has(l.lineId)) throw new DomainError(__('Siparişte olmayan satır.'))
        await upsertMove(deps, ctx, {
          order_id: o.id,
          order_line_id: l.lineId,
          kind: 'receipt',
          source_type: 'purchase.manual',
          source_id: documentId,
          source_no: documentNo,
          qty: qtyText(qty(l.qty)),
        })
      }
      await recompute(deps, ctx, o.id)
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        sourceText('Mal kabulü elle işlendi ({documentNo}, {ctx}).', { documentNo, ctx: input.date ?? today(ctx) })
      )
    },
  }

  const stock: CommandHandlerRegistration<InboundReceipt, void> = {
    command: RecordStockReceipt,
    access: O_RECORD,
    async handle(input, ctx) {
      if (input.sourceType !== SOURCE) return
      const o = await deps.t.orders.lockForUpdate({ id: input.orderId })
      if (!o) throw new NotFoundError(__('{documentNo}: kaynak satın alma siparişi bulunamadı.', { documentNo: input.documentNo }))
      if (o.status !== 'confirmed' && o.status !== 'done')
        throw new DomainError(__('{documentNo}: {number} siparişi {status} durumunda; kabul işlenemez.', { documentNo: input.documentNo, number: o.number, status: o.status }))
      const lineIds = new Set((await orderLines(deps, o.id)).map((l) => l.id))
      // Aynı satır birden çok kabul satırına (lot) bölünebilir: belge × satır toplamı yazılır.
      const totals = new Map<string, string[]>()
      for (const l of input.lines) totals.set(l.lineId, [...(totals.get(l.lineId) ?? []), l.qty])
      for (const [lineId, qtys] of totals) {
        if (!lineIds.has(lineId)) throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: o.number }))
        await upsertMove(deps, ctx, {
          order_id: o.id,
          order_line_id: lineId,
          kind: 'receipt',
          source_type: 'stock.receipt',
          source_id: input.documentId,
          source_no: input.documentNo,
          qty: sumQty(qtys),
        })
      }
      await recompute(deps, ctx, o.id, { strictTolerance: false })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Mal kabul {documentNo} işlendi.', { documentNo: input.documentNo }))
    },
  }

  const request: CommandHandlerRegistration<{ id: string; version: number }, { transferNo: string }> = {
    command: RequestOrderReceipt,
    access: MANUAL,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      if (!deps.modules.has('stock')) throw new ValidationError(__('Stok modülü kurulu değil; mal kabulünü sipariş ekranından işleyin.'), [])
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(['confirmed'], o.status, __('Yalnızca onaylı sipariş için mal kabul emri açılır.'))
      const lines = (await orderLines(deps, o.id))
        .map((l) => ({ ...l, qty_open: qtyText(qty(l.qty_ordered).subtract(qty(l.qty_received))) }))
        .filter((l) => qty(l.qty_open).compare(qty('0')) > 0)
      if (!lines.length) throw new DomainError(__('Siparişin kabul bekleyen miktarı yok.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { updated_at: ctx.now().toISOString() })
      const transferNo = await openReceipt(deps, ctx, o, lines, true)
      ctx.audit.resource(ORDER_RESOURCE, o.id)
      return { transferNo: transferNo ?? '' }
    },
  }
  return [manual, stock, request]
}
