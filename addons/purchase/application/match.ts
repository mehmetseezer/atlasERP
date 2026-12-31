/**
 * Üçlü eşleştirme (Modül Kitapçığı 15.6 iş kuralı 6): satıcı faturası satırı sipariş satırına
 * bağlanır (finance.invoice-posted.v1). Faturalanan miktar kabul politikasında kabul edilen,
 * sipariş politikasında sipariş miktarını aşarsa; fatura birim fiyatı sipariş fiyatından tolerans
 * (% veya birim tutar) dışında ayrılırsa eşleştirme farkı açılır ve finance'a bildirilir.
 * Malın maliyeti faturadaki tutardır (ADR-0070): tolerans içindeki fiyat ve kur farkı fatura gelince,
 * tolerans dışındaki fark kabul edilince stok maliyetine yansır (AdjustReceiptCost); fatura iptal edilirse geri alınır.
 */
import { DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import {
  ID,
  InputReader,
  defineCommand,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  ListMatchExceptions,
  PurchaseMatchExceptionOpenedV1,
  PurchaseMatchExceptionResolvedV1,
  ResolveMatchException,
  type MatchExceptionDto,
  type MatchStatusDto,
} from '../contracts/index.ts'
import {
  billLimit,
  netUnitPrice,
  parsePercent,
  priceText,
  priceWithinTolerance,
  qty,
  qtyText,
  unitPriceToLocal,
} from '../domain/purchase.ts'
import { LOCAL_CURRENCY, ORDER_RESOURCE, O_READ, O_RECORD, type PurchaseDeps } from './deps.ts'
import { orderLink, orderScope } from './orders.ts'
import { recompute, unitCostLocal, upsertMove } from './receipts.ts'
import type { MatchExceptionRow, OrderLineRow, OrderRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { supplierNames, variantNames } from './supplier-prices.ts'

type Ctx = HandlerContext
export const MATCH_RESOURCE = 'purchase.match-exception'
const RESOLVE = { permission: 'purchase.match.resolve' } as const

/** finance'tan gelen satıcı faturası (bkz. adapters/finance.ts): yalnızca satın alma satırları. */
export interface InboundBill {
  /** Alış iade faturası: eşleştirilmez, iade faturası kesilen miktar yazılır */
  readonly isReturn?: boolean
  readonly documentId: string
  readonly documentNo: string
  /** Fatura kuru; boşsa sipariş kuru */
  readonly rate?: string
  readonly lines: ReadonlyArray<{
    readonly orderId: string
    readonly lineId: string
    readonly qty: string
    /** Boşsa fiyat eşleştirmesi yapılmaz */
    readonly unitPrice: string
    readonly lineRef: string
  }>
}
export interface InboundBillCancel {
  readonly documentId: string
  readonly documentNo: string
}

/** İç komutlar: finance olay tüketicileri çağırır. */
export const RecordVendorBill = defineCommand<InboundBill, void>('purchase.record-vendor-bill.v1')
export const CancelVendorBill = defineCommand<InboundBillCancel, void>('purchase.cancel-vendor-bill.v1')

type Names = ReadonlyMap<string, { code: string; name: string }>

function toDto(
  e: MatchExceptionRow,
  orders: ReadonlyMap<string, OrderRow>,
  lines: ReadonlyMap<string, OrderLineRow>,
  suppliers: Names,
  variants: Names
): MatchExceptionDto {
  const o = orders.get(e.order_id)
  const l = lines.get(e.order_line_id)
  return {
    id: e.id,
    orderId: e.order_id,
    orderNo: o?.number ?? '',
    supplierId: o?.supplier_id ?? '',
    supplierName: o ? (suppliers.get(o.supplier_id)?.name ?? '') : '',
    lineId: e.order_line_id,
    lineSequence: l?.sequence ?? 0,
    variantCode: l ? (variants.get(l.variant_id)?.code ?? '') : '',
    description: l?.description ?? '',
    billId: e.bill_id,
    billNo: e.bill_no,
    type: e.type,
    expected: e.expected,
    actual: e.actual,
    qty: e.qty,
    currencyCode: e.currency_code,
    status: e.status,
    note: e.note,
    resolvedBy: e.resolved_by,
    resolvedAt: e.resolved_at,
    version: e.version,
    createdAt: e.created_at,
  }
}

async function dtos(deps: PurchaseDeps, rows: readonly MatchExceptionRow[]): Promise<MatchExceptionDto[]> {
  const orderIds = [...new Set(rows.map((r) => r.order_id))]
  const orders = new Map<string, OrderRow>()
  const lines = new Map<string, OrderLineRow>()
  for (const id of orderIds) {
    const o = await deps.t.orders.findOne({ id })
    if (o) orders.set(id, o)
    for (const l of await deps.t.orderLines.find({ order_id: id })) lines.set(l.id, l)
  }
  const [suppliers, variants] = await Promise.all([supplierNames(deps), variantNames(deps)])
  return rows.map((r) => toDto(r, orders, lines, suppliers, variants))
}

const payload = (e: MatchExceptionRow, o: Pick<OrderRow, 'number'>) => ({
  exceptionId: e.id,
  orderId: e.order_id,
  orderNo: o.number,
  billId: e.bill_id,
  billNo: e.bill_no,
  type: e.type,
  expected: e.expected,
  actual: e.actual,
  status: e.status,
})

async function notifyBuyer(ctx: Ctx, o: OrderRow, title: string, body: string) {
  if (!o.buyer_user_id) return
  await ctx.notifications.notify([o.buyer_user_id], {
    kind: 'purchase.match-exception',
    title: `${o.number}: ${title}`,
    body,
    link: orderLink(o.id),
    resource: { type: ORDER_RESOURCE, id: o.id },
  })
}

/** Fark kaydını açar ya da (aynı fatura × satır × tür) günceller; yeni açıldıysa true. */
async function openException(
  deps: PurchaseDeps,
  ctx: Ctx,
  o: OrderRow,
  e: Pick<
    MatchExceptionRow,
    'order_line_id' | 'bill_id' | 'bill_no' | 'bill_line_ref' | 'type' | 'expected' | 'actual' | 'qty'
  >
): Promise<boolean> {
  const now = ctx.now().toISOString()
  const existing = await deps.t.matchExceptions.findOne({
    bill_id: e.bill_id,
    order_line_id: e.order_line_id,
    type: e.type,
  })
  if (existing && existing.status === 'open' && existing.expected === e.expected && existing.actual === e.actual)
    return false
  const row: MatchExceptionRow = {
    id: existing?.id ?? ctx.newId(),
    company_id: ctx.companyId!,
    order_id: o.id,
    ...e,
    currency_code: o.currency_code,
    status: 'open',
    note: '',
    resolved_by: null,
    resolved_at: '',
    version: (existing?.version ?? 0) + 1,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
  if (existing) {
    const { id: _id, company_id: _company, created_at: _created, ...patch } = row
    await deps.t.matchExceptions.update({ id: existing.id }, patch)
  } else await deps.t.matchExceptions.insert(row)
  ctx.publish(PurchaseMatchExceptionOpenedV1, payload(row, o))
  return true
}

/** İade faturasının satır başına miktarını yazar; aynı fatura yeniden gelirse üzerine yazılır. */
async function recordCredit(
  deps: PurchaseDeps,
  ctx: Ctx,
  orderId: string,
  sourceId: string,
  sourceNo: string,
  lines: InboundBill['lines']
) {
  const now = ctx.now().toISOString()
  for (const lineId of new Set(lines.map((l) => l.lineId))) {
    const amount = qtyText(lines.filter((l) => l.lineId === lineId).reduce((s, l) => s.add(qty(l.qty)), qty('0')))
    const existing = await deps.t.credits.findOne({ source_id: sourceId, order_line_id: lineId })
    if (existing) await deps.t.credits.update({ id: existing.id }, { qty: amount, updated_at: now })
    else
      await deps.t.credits.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        order_id: orderId,
        order_line_id: lineId,
        source_id: sourceId,
        source_no: sourceNo,
        qty: amount,
        is_cancelled: 0,
        created_at: now,
        updated_at: now,
      })
  }
}

/**
 * Faturanın kapsadığı kabul aralığı: siparişin faturaları kabul edilen malı geliş sırasıyla kapatır,
 * bu yüzden önceki faturaların miktarı atlanır.
 */
async function billedBefore(deps: PurchaseDeps, e: Pick<MatchExceptionRow, 'order_id' | 'order_line_id' | 'bill_id'>): Promise<string> {
  const bills = await deps.t.moves.find({ order_id: e.order_id, order_line_id: e.order_line_id, kind: 'bill' })
  const own = bills.find((m) => m.source_id === e.bill_id)
  const before = bills.filter(
    (m) =>
      !m.is_cancelled &&
      m.source_id !== e.bill_id &&
      (!own || `${m.created_at} ${m.id}`.localeCompare(`${own.created_at} ${own.id}`) < 0)
  )
  return qtyText(before.reduce((s, m) => s.add(qty(m.qty)), qty('0')))
}

const localCost = (o: OrderRow, price: string, rate: string) =>
  o.currency_code === LOCAL_CURRENCY ? priceText(price) : unitPriceToLocal(price, rate || o.rate)

/** Faturanın birim fiyatını ve kurunu kapsadığı malın stok maliyetine yansıtır; değişen yoksa `undefined`. */
async function applyBillCost(deps: PurchaseDeps, ctx: Ctx, o: OrderRow, lineId: string, billId: string, reason: string) {
  if (!deps.modules.has('stock')) return undefined
  const move = await deps.t.moves.findOne({ kind: 'bill', source_id: billId, order_line_id: lineId })
  if (!move?.unit_price || move.stock_cost) return undefined
  const unitCost = localCost(o, move.unit_price, move.rate)
  const r = await deps.warehouses.adjustCost({
    orderId: o.id,
    lineId,
    unitCost,
    qty: move.qty,
    skipQty: await billedBefore(deps, { order_id: o.id, order_line_id: lineId, bill_id: billId }),
    reason,
  })
  if (r?.adjusted) await deps.t.moves.update({ id: move.id }, { stock_cost: unitCost, updated_at: ctx.now().toISOString() })
  return r?.adjusted ? r : undefined
}

export function matchQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ status?: MatchStatusDto; orderId?: string }, MatchExceptionDto[]> = {
    query: ListMatchExceptions,
    access: O_READ,
    async handle(input, ctx) {
      const where = {
        ...(input?.status ? { status: input.status } : {}),
        ...(input?.orderId ? { order_id: input.orderId } : {}),
      }
      const rows = await deps.t.matchExceptions.find(where, { orderBy: [['created_at', 'desc']] })
      const scope = await orderScope(ctx)
      const visible: MatchExceptionRow[] = []
      for (const r of rows) {
        const o = await deps.t.orders.findOne({ id: r.order_id })
        if (o && scope(o)) visible.push(r)
      }
      return dtos(deps, visible)
    },
  }
  return [list]
}

export function matchCommandHandlers(deps: PurchaseDeps) {
  const record: CommandHandlerRegistration<InboundBill, void> = {
    command: RecordVendorBill,
    access: O_RECORD,
    async handle(input, ctx) {
      const settings = await loadSettings(deps)
      const percent = parsePercent(settings.price_tolerance_percent) ?? parsePercent('0')!
      const byOrder = new Map<string, InboundBill['lines'][number][]>()
      for (const l of input.lines) byOrder.set(l.orderId, [...(byOrder.get(l.orderId) ?? []), l])
      for (const [orderId, billLines] of byOrder) {
        const o = await deps.t.orders.lockForUpdate({ id: orderId })
        if (!o) throw new NotFoundError(__('{documentNo}: kaynak satın alma siparişi bulunamadı.', { documentNo: input.documentNo }))
        if (o.status !== 'confirmed' && o.status !== 'done')
          throw new DomainError(
            __('{documentNo}: {number} siparişi {status} durumunda; fatura eşleştirilemez.', { documentNo: input.documentNo, number: o.number, status: o.status })
          )
        const lines = new Map((await deps.t.orderLines.find({ order_id: o.id })).map((l) => [l.id, l]))
        if (input.isReturn) {
          await recordCredit(deps, ctx, o.id, input.documentId, input.documentNo, billLines)
          await recompute(deps, ctx, o.id, { strictTolerance: false })
          await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Alış iade faturası {documentNo} işlendi.', { documentNo: input.documentNo }))
          continue
        }
        // Aynı satır faturada birden çok kez geçebilir: miktar toplanır, son fiyat alınır.
        const merged = new Map<string, { qty: string; unitPrice: string; lineRef: string }>()
        for (const l of billLines) {
          if (!lines.has(l.lineId)) throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: o.number }))
          const prev = merged.get(l.lineId)
          merged.set(l.lineId, {
            qty: qtyText(qty(prev?.qty ?? '0').add(qty(l.qty))),
            unitPrice: l.unitPrice || prev?.unitPrice || '',
            lineRef: l.lineRef || prev?.lineRef || '',
          })
        }
        for (const [lineId, m] of merged)
          await upsertMove(deps, ctx, {
            order_id: o.id,
            order_line_id: lineId,
            kind: 'bill',
            source_type: 'finance.invoice',
            source_id: input.documentId,
            source_no: input.documentNo,
            qty: m.qty,
            unit_price: m.unitPrice ? priceText(m.unitPrice) : '',
            rate: input.rate ?? '',
          })
        await recompute(deps, ctx, o.id, { strictTolerance: false })
        await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Satıcı faturası {documentNo} eşleştirildi.', { documentNo: input.documentNo }))
        const fresh = new Map((await deps.t.orderLines.find({ order_id: o.id })).map((l) => [l.id, l]))
        const opened: string[] = []
        for (const [lineId, m] of merged) {
          const l = fresh.get(lineId)!
          const limit = billLimit(o.bill_policy, { qtyOrdered: l.qty_ordered, qtyReceived: l.qty_received })
          const base = {
            order_line_id: lineId,
            bill_id: input.documentId,
            bill_no: input.documentNo,
            bill_line_ref: m.lineRef,
          }
          if (qty(l.qty_billed).compare(qty(limit)) > 0) {
            const isNew = await openException(deps, ctx, o, {
              ...base,
              type: 'qty',
              expected: limit,
              actual: l.qty_billed,
              qty: m.qty,
            })
            if (isNew)
              opened.push(
                __('satır {sequence}: faturalanan {qty_billed}, {bill_policy} {limit}', { sequence: l.sequence, qty_billed: l.qty_billed, bill_policy: o.bill_policy === 'ordered' ? __('sipariş') : __('kabul'), limit })
              )
          }
          if (m.unitPrice) {
            const expected = netUnitPrice(l.line_subtotal, l.qty_ordered)
            const actual = priceText(m.unitPrice)
            if (!priceWithinTolerance(expected, actual, percent, settings.price_tolerance_amount)) {
              const isNew = await openException(deps, ctx, o, { ...base, type: 'price', expected, actual, qty: m.qty })
              if (isNew)
                opened.push(__('satır {sequence}: sipariş fiyatı {expected}, fatura {actual} {currency_code}', { sequence: l.sequence, expected, actual, currency_code: o.currency_code }))
            } else if (localCost(o, actual, input.rate ?? '') !== localCost(o, expected, o.rate))
              await applyBillCost(deps, ctx, o, lineId, input.documentId, sourceText('{number} faturası {bill_no}', { number: o.number, bill_no: input.documentNo }))
          }
        }
        if (opened.length) {
          await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Eşleştirme farkı ({documentNo}): {opened}.', { documentNo: input.documentNo, opened: opened.join('; ') }))
          await notifyBuyer(ctx, o, sourceText('eşleştirme farkı'), `${input.documentNo}: ${opened.join('; ')}`)
        }
      }
    },
  }

  const cancel: CommandHandlerRegistration<InboundBillCancel, void> = {
    command: CancelVendorBill,
    access: O_RECORD,
    async handle(input, ctx) {
      const moves = await deps.t.moves.find({ kind: 'bill', source_id: input.documentId })
      const now = ctx.now().toISOString()
      for (const m of moves) {
        const o = m.stock_cost && !m.is_cancelled ? await deps.t.orders.findOne({ id: m.order_id }) : undefined
        const l = o && (await deps.t.orderLines.findOne({ id: m.order_line_id }))
        // Faturanın yansıttığı fark geri alınır; mal yeniden sipariş fiyatıyla durur.
        if (o && l)
          await deps.warehouses.adjustCost({
            orderId: o.id,
            lineId: l.id,
            unitCost: unitCostLocal(o, l),
            fromCost: m.stock_cost,
            qty: m.qty,
            skipQty: await billedBefore(deps, { order_id: o.id, order_line_id: l.id, bill_id: input.documentId }),
            reason: sourceText('{number} faturası {bill_no} iptal edildi', { number: o.number, bill_no: input.documentNo }),
          })
        await deps.t.moves.update({ id: m.id }, { is_cancelled: 1, stock_cost: '', updated_at: now })
      }
      const credits = await deps.t.credits.find({ source_id: input.documentId })
      for (const c of credits) await deps.t.credits.update({ id: c.id }, { is_cancelled: 1, updated_at: now })
      for (const orderId of new Set([...moves, ...credits].map((m) => m.order_id))) {
        await recompute(deps, ctx, orderId, { strictTolerance: false })
        await ctx.activity.note(ORDER_RESOURCE, orderId, sourceText('Satıcı faturası {documentNo} iptal edildi.', { documentNo: input.documentNo }))
      }
      for (const e of await deps.t.matchExceptions.find({ bill_id: input.documentId, status: 'open' })) {
        const patch = {
          status: 'void' as const,
          note: __('Fatura iptal edildi.'),
          resolved_at: now,
          version: e.version + 1,
          updated_at: now,
        }
        await deps.t.matchExceptions.update({ id: e.id }, patch)
        const row = { ...e, ...patch }
        const o = await deps.t.orders.findOne({ id: e.order_id })
        ctx.publish(PurchaseMatchExceptionResolvedV1, payload(row, o ?? { number: '' }))
      }
    },
  }

  const resolve: CommandHandlerRegistration<
    { id: string; version: number; decision: 'accept' | 'reject'; note?: string },
    MatchExceptionDto
  > = {
    command: ResolveMatchException,
    access: RESOLVE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const decision = r.text('decision', { required: true }) ?? ''
      if (decision && decision !== 'accept' && decision !== 'reject')
        r.issues.push({ path: 'decision', message: __('accept veya reject') })
      const note = r.text('note', { max: 500 })
      if (decision === 'reject' && !note) r.issues.push({ path: 'note', message: __('ret gerekçesi zorunlu') })
      r.done()
      return { id, version, decision: decision as 'accept' | 'reject', ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const e = await deps.t.matchExceptions.lockForUpdate({ id: input.id })
      if (!e) throw new NotFoundError(__('Eşleştirme farkı bulunamadı.'))
      const o = await deps.t.orders.findOne({ id: e.order_id })
      if (!o || !(await orderScope(ctx))(o)) throw new NotFoundError(__('Eşleştirme farkı bulunamadı.'))
      if (e.status !== 'open') throw new DomainError(__('Yalnızca açık eşleştirme farkı çözülebilir.'))
      const now = ctx.now().toISOString()
      const status = input.decision === 'accept' ? ('accepted' as const) : ('rejected' as const)
      await deps.t.matchExceptions.updateVersioned({ id: e.id }, input.version, {
        status,
        note: input.note ?? '',
        resolved_by: ctx.principal?.userId ?? null,
        resolved_at: now,
        updated_at: now,
      })
      let effect = ''
      if (status === 'accepted' && e.type === 'price' && deps.modules.has('stock')) {
        const r = await applyBillCost(deps, ctx, o, e.order_line_id, e.bill_id, sourceText('{number} fiyat farkı kabulü ({bill_no})', { number: o.number, bill_no: e.bill_no }))
        effect = r
          ? sourceText(' Stok maliyeti düzeltildi: stok değeri {inventoryValue}, maliyet farkı {varianceValue} TL.', { inventoryValue: r.inventoryValue, varianceValue: r.varianceValue })
          : (' ' + sourceText('Tamamlanmış mal kabulü olmadığından stok maliyeti değişmedi.'))
      }
      const label = e.type === 'price' ? sourceText('fiyat farkı') : sourceText('miktar farkı')
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        `${e.bill_no} ${label} ${status === 'accepted' ? 'kabul edildi' : 'reddedildi'}${input.note ? `: ${input.note}` : ''}.${effect}`
      )
      ctx.audit.resource(MATCH_RESOURCE, e.id, { status: { before: 'open', after: status } })
      const row = { ...e, status }
      ctx.publish(PurchaseMatchExceptionResolvedV1, payload(row, o))
      const [dto] = await dtos(deps, [
        {
          ...e,
          status,
          note: input.note ?? '',
          resolved_by: ctx.principal?.userId ?? null,
          resolved_at: now,
          version: input.version + 1,
        },
      ])
      return dto!
    },
  }

  return [record, cancel, resolve]
}
