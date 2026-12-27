/**
 * Satın alma iadesi (Modül Kitapçığı 15.1, 15.6 iş kuralı 8): iade kabul edilmiş miktar kadar
 * yapılabilir. Taslak → onaylı (stock kuruluysa tedarikçiye sevk emri) · iptal. Onaylı iade
 * sipariş satırının iade miktarına yazılır; satıcıdan iade faturası beklenir (finance).
 */
import { DomainError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import {
  draftNumber,
  ID,
  InputReader,
  issueNumber,
  readPageRequest,
  tablePage,
  defineCommand,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CancelPurchaseReturn,
  ConfirmPurchaseReturn,
  CreatePurchaseReturn,
  DeletePurchaseReturn,
  GetPurchaseReturn,
  ListPurchaseReturns,
  UpdatePurchaseReturn,
  PagePurchaseReturns,
  type PurchaseReturnDetailDto,
  type PurchaseReturnDto,
  type PurchaseReturnInput,
} from '../contracts/index.ts'
import { normalizeQty, qty, qtyText, sumQty } from '../domain/purchase.ts'
import { DATE, ORDER_RESOURCE, O_RECORD, today, type PurchaseDeps } from './deps.ts'
import { assertStatus, loadOrder, orderLines, orderScope, orderRule } from './orders.ts'
import { recompute, SOURCE, type InboundReceipt } from './receipts.ts'
import type { OrderLineRow, ReturnLineRow, ReturnRow } from './rows.ts'
import { supplierNames, variantNames, supplierSearch, orderSearch } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>
export const RETURN_SEQUENCE = translated({
  code: 'purchase.return',
  pattern: 'SAI-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satın alma iadesi',
} as const)
export const RETURN_RESOURCE = 'purchase.return'
export const R_READ = { permission: 'purchase.return.read' } as const
const R_CREATE = { permission: 'purchase.return.create' } as const
const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/

/** İç komut: stokta mal kabul belgesinden yapılan tedarikçi iadesini siparişe işler (olay tüketicisi çağırır). */
export const RecordStockReturnToSupplier = defineCommand<InboundReceipt & { readonly date: string }, void>('purchase.record-stock-return.v1')
/** İç komut: iadenin stoktaki çıkış emri iptal edildi (olay tüketicisi çağırır). */
export const RecordReturnShipmentCancelled = defineCommand<{ readonly returnId: string; readonly documentNo: string }, void>('purchase.record-return-shipment-cancelled.v1')

/** Satır başına iade edilebilir miktar: kabul − (bu iade hariç) onaylı iadeler. */
async function returnable(deps: PurchaseDeps, orderId: string, excludeReturnId?: string) {
  const lines = await orderLines(deps, orderId)
  const confirmed = (await deps.t.returns.find({ order_id: orderId, status: 'confirmed' })).filter(
    (r) => r.id !== excludeReturnId
  )
  const ids = new Set(confirmed.map((r) => r.id))
  const used = (await deps.t.returnLines.find({})).filter((l) => ids.has(l.return_id))
  const map = new Map<string, { line: OrderLineRow; left: string }>()
  for (const l of lines) {
    const out = used.filter((u) => u.order_line_id === l.id).reduce((s, u) => s.add(qty(u.qty)), qty('0'))
    map.set(l.id, { line: l, left: qtyText(qty(l.qty_received).subtract(out)) })
  }
  return map
}

function toReturn(r: ReturnRow, orderNo: string, supplierName: string): PurchaseReturnDto {
  return {
    id: r.id,
    number: r.number,
    orderId: r.order_id,
    orderNo,
    supplierId: r.supplier_id,
    supplierName,
    returnDate: r.return_date,
    reason: r.reason,
    status: r.status,
    transferNo: r.transfer_no,
    fromQuarantine: r.from_quarantine === 1,
    confirmedAt: r.confirmed_at,
    version: r.version,
    createdAt: r.created_at,
  }
}

async function detail(deps: PurchaseDeps, ctx: Ctx, id: string): Promise<PurchaseReturnDetailDto> {
  const r = await deps.t.returns.findOne({ id })
  if (!r) throw new NotFoundError(__('Satın alma iadesi bulunamadı.'))
  const o = await loadOrder(deps, ctx, r.order_id)
  const [lines, names, variants, left] = await Promise.all([
    deps.t.returnLines.find({ return_id: id }, { orderBy: [['sequence', 'asc']] }),
    supplierNames(deps),
    variantNames(deps),
    returnable(deps, r.order_id, r.id),
  ])
  return {
    ...toReturn(r, o.number, names.get(r.supplier_id)?.name ?? ''),
    lines: lines.map((l) => ({
      id: l.id,
      orderLineId: l.order_line_id,
      variantId: l.variant_id,
      variantCode: variants.get(l.variant_id)?.code ?? '',
      description: left.get(l.order_line_id)?.line.description ?? variants.get(l.variant_id)?.name ?? '',
      qty: l.qty,
      uomCode: l.uom_code,
      returnable: left.get(l.order_line_id)?.left ?? '0',
    })),
  }
}

function readInput(input: unknown, withOrder: boolean) {
  const r = new InputReader(input)
  const orderId = withOrder ? (r.text('orderId', { required: true, pattern: ID }) ?? '') : ''
  const returnDate = r.text('returnDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const reason = r.text('reason', { max: 500 })
  const fromQuarantine = r.bool('fromQuarantine')
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: Array<{ orderLineId: string; qty: string }> = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('liste olmalı') })
  else
    for (const [i, item] of raw.entries()) {
      const l = new InputReader(item)
      const orderLineId = l.text('orderLineId', { required: true, pattern: ID }) ?? ''
      const q = l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
      r.absorb(`lines.${i}`, l)
      lines.push({ orderLineId, qty: q.replace(',', '.') })
    }
  return { r, value: { orderId, ...(returnDate ? { returnDate } : {}), ...(reason ? { reason } : {}), ...(fromQuarantine ? { fromQuarantine } : {}), lines } }
}

/** İş kuralı 8: satır miktarı iade edilebilir miktarı aşamaz; sıfır satırlar atılır. */
async function buildLines(
  deps: PurchaseDeps,
  orderId: string,
  inputs: ReadonlyArray<{ orderLineId: string; qty: string }>,
  excludeReturnId?: string
) {
  const left = await returnable(deps, orderId, excludeReturnId)
  const issues: Array<{ path: string; message: string }> = []
  const out: Array<Omit<ReturnLineRow, 'id' | 'company_id' | 'return_id'>> = []
  for (const [i, l] of inputs.entries()) {
    if (qty(l.qty).isZero()) continue
    const found = left.get(l.orderLineId)
    if (!found) {
      issues.push({ path: `lines.${i}.orderLineId`, message: __('siparişte olmayan satır') })
      continue
    }
    if (qty(l.qty).compare(qty(found.left)) > 0)
      issues.push({ path: `lines.${i}.qty`, message: __('en çok {left} iade edilebilir (kabul edilen miktar)', { left: found.left }) })
    out.push({
      order_line_id: l.orderLineId,
      variant_id: found.line.variant_id,
      qty: normalizeQty(l.qty),
      uom_code: found.line.uom_code,
      sequence: (out.length + 1) * 10,
    })
  }
  if (!out.length && !issues.length) issues.push({ path: 'lines', message: __('en az bir satırda iade miktarı girin') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return out
}

async function writeLines(
  deps: PurchaseDeps,
  ctx: Ctx,
  returnId: string,
  lines: Awaited<ReturnType<typeof buildLines>>
) {
  await deps.t.returnLines.delete({ return_id: returnId })
  for (const l of lines)
    await deps.t.returnLines.insert({ ...l, id: ctx.newId(), company_id: ctx.companyId!, return_id: returnId })
}

export async function lockReturn(deps: PurchaseDeps, ctx: Ctx, id: string): Promise<ReturnRow> {
  const r = await deps.t.returns.lockForUpdate({ id })
  if (!r) throw new NotFoundError(__('Satın alma iadesi bulunamadı.'))
  await loadOrder(deps, ctx, r.order_id) // kayıt kuralı siparişten gelir
  return r
}

const ref = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  r.done()
  return { id, version }
}

export function returnQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ orderId?: string; status?: string }, PurchaseReturnDto[]> = {
    query: ListPurchaseReturns,
    access: R_READ,
    async handle(input, ctx) {
      const where = {
        ...(input?.orderId ? { order_id: input.orderId } : {}),
        ...(input?.status ? { status: input.status as ReturnRow['status'] } : {}),
      }
      const [rows, names, scope] = await Promise.all([
        deps.t.returns.find(where, {
          orderBy: [
            ['return_date', 'desc'],
            ['number', 'desc'],
          ],
        }),
        supplierNames(deps),
        orderScope(ctx),
      ])
      const orders = new Map((await deps.t.orders.find({})).map((o) => [o.id, o]))
      return rows
        .filter((r) => {
          const o = orders.get(r.order_id)
          return !!o && scope(o)
        })
        .map((r) => toReturn(r, orders.get(r.order_id)!.number, names.get(r.supplier_id)?.name ?? ''))
    },
  }
  const page: QueryHandlerRegistration<object & { grid: PageRequest }, PageResult<PurchaseReturnDto>> = {
    query: PagePurchaseReturns,
    access: R_READ,
    async handle(input, ctx) {
      // İade, siparişinin kayıt kuralına uyar; bütün siparişleri gören kullanıcıda süzgeç gerekmez.
      const rule = await orderRule(ctx)
      const open = rule.some((filter) => Object.keys(filter).length === 0)
      const found = await tablePage<ReturnRow>(
        deps.t.returns,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RETURN_RESOURCE) } }], open: [{ status: 'draft' }] },
          where: open ? {} : { order_id: { in: (await deps.t.orders.select({ anyOf: [rule] })).map((o) => o.id) } },
          orderBy: [
            ['return_date', 'desc'],
            ['number', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { number: 'number', orderNo: orderSearch(deps), supplier: supplierSearch(deps).supplier }
      )
      const [names, orders] = await Promise.all([
        supplierNames(deps, found.rows.map((r) => r.supplier_id)),
        deps.t.orders.select({ where: { id: { in: found.rows.map((r) => r.order_id) } } }),
      ])
      const numbers = new Map(orders.map((o) => [o.id, o.number]))
      return {
        ...found,
        rows: found.rows.map((r) => toReturn(r, numbers.get(r.order_id) ?? '', names.get(r.supplier_id)?.name ?? '')),
      }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PurchaseReturnDetailDto> = {
    query: GetPurchaseReturn,
    access: R_READ,
    handle: (input, ctx) => detail(deps, ctx, input.id),
  }
  return [list, page, get]
}

export function returnCommandHandlers(deps: PurchaseDeps) {
  const create: CommandHandlerRegistration<PurchaseReturnInput, PurchaseReturnDetailDto> = {
    command: CreatePurchaseReturn,
    access: R_CREATE,
    validate(input) {
      const { r, value } = readInput(input, true)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.orderId)
      assertStatus(['confirmed', 'done'], o.status, __('Yalnızca onaylı veya tamamlanmış siparişten iade açılır.'))
      const lines = await buildLines(deps, o.id, input.lines)
      const id = ctx.newId()
      const now = ctx.now().toISOString()
      const row: ReturnRow = {
        id,
        company_id: ctx.companyId!,
        number: draftNumber(id),
        order_id: o.id,
        supplier_id: o.supplier_id,
        buyer_user_id: o.buyer_user_id,
        return_date: input.returnDate ?? today(ctx),
        reason: input.reason ?? '',
        status: 'draft',
        transfer_no: '',
        from_quarantine: input.fromQuarantine ? 1 : 0,
        confirmed_at: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.returns.insert(row)
      await writeLines(deps, ctx, row.id, lines)
      ctx.audit.resource(RETURN_RESOURCE, row.id)
      return detail(deps, ctx, row.id)
    },
  }

  const update: CommandHandlerRegistration<
    Omit<PurchaseReturnInput, 'orderId'> & { id: string; version: number },
    PurchaseReturnDetailDto
  > = {
    command: UpdatePurchaseReturn,
    access: R_CREATE,
    validate(input) {
      const { r, value } = readInput(input, false)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      const { orderId: _omit, ...rest } = value
      return { ...rest, id, version }
    },
    async handle(input, ctx) {
      const before = await lockReturn(deps, ctx, input.id)
      assertStatus(['draft'], before.status, __('Yalnızca taslak iade düzenlenebilir.'))
      const lines = await buildLines(deps, before.order_id, input.lines, before.id)
      await deps.t.returns.updateVersioned({ id: before.id }, input.version, {
        return_date: input.returnDate ?? before.return_date,
        reason: input.reason ?? '',
        from_quarantine: input.fromQuarantine ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, before.id, lines)
      ctx.audit.resource(RETURN_RESOURCE, before.id)
      return detail(deps, ctx, before.id)
    },
  }

  const confirm: CommandHandlerRegistration<{ id: string; version: number }, PurchaseReturnDetailDto> = {
    command: ConfirmPurchaseReturn,
    access: R_CREATE,
    validate: ref,
    async handle(input, ctx) {
      const draft = await lockReturn(deps, ctx, input.id)
      assertStatus(['draft'], draft.status, __('Yalnızca taslak iade onaylanabilir.'))
      const r = { ...draft, number: await issueNumber(draft.number, () => ctx.sequences.next(RETURN_SEQUENCE.code)) }
      const lines = await deps.t.returnLines.find({ return_id: r.id }, { orderBy: [['sequence', 'asc']] })
      // Onay anında yeniden denetlenir: taslaktan sonra başka iade onaylanmış olabilir.
      await buildLines(
        deps,
        r.order_id,
        lines.map((l) => ({ orderLineId: l.order_line_id, qty: l.qty })),
        r.id
      )
      const now = ctx.now().toISOString()
      await deps.t.returns.updateVersioned({ id: r.id }, input.version, {
        number: r.number,
        status: 'confirmed',
        confirmed_at: now,
        updated_at: now,
      })
      let transferNo: string | null = null
      if (deps.modules.has('stock')) {
        const o = await deps.t.orders.findOne({ id: r.order_id })
        transferNo = await deps.warehouses.returnToSupplier({
          returnId: r.id,
          returnNo: r.number,
          supplierId: r.supplier_id,
          warehouseId: o?.warehouse_id ?? null,
          fromQuarantine: r.from_quarantine === 1,
          date: r.return_date,
          lines: lines.map((l) => ({ lineId: l.id, variantId: l.variant_id, qty: l.qty, uomCode: l.uom_code })),
        })
        if (transferNo) await deps.t.returns.update({ id: r.id }, { transfer_no: transferNo })
      }
      await recompute(deps, ctx, r.order_id)
      await ctx.activity.note(
        RETURN_RESOURCE,
        r.id,
        transferNo ? sourceText('İade onaylandı; tedarikçiye sevk emri {transferNo} açıldı.', { transferNo }) : sourceText('İade onaylandı.')
      )
      ctx.audit.resource(RETURN_RESOURCE, r.id, { status: { before: 'draft', after: 'confirmed' } })
      return detail(deps, ctx, r.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number }, PurchaseReturnDetailDto> = {
    command: CancelPurchaseReturn,
    access: R_CREATE,
    validate: ref,
    async handle(input, ctx) {
      const r = await lockReturn(deps, ctx, input.id)
      if (r.status !== 'draft') throw new DomainError(__('Yalnızca taslak iade iptal edilebilir.'))
      await deps.t.returns.updateVersioned({ id: r.id }, input.version, {
        status: 'cancelled',
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(RETURN_RESOURCE, r.id, { status: { before: r.status, after: 'cancelled' } })
      return detail(deps, ctx, r.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePurchaseReturn,
    access: R_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const r = await lockReturn(deps, ctx, input.id)
      assertStatus(['draft', 'cancelled'], r.status, __('Yalnızca taslak veya iptal edilmiş iade silinebilir.'))
      await deps.t.returnLines.delete({ return_id: r.id })
      await deps.t.returns.delete({ id: r.id })
      ctx.audit.resource(RETURN_RESOURCE, r.id, { number: { before: r.number } })
    },
  }

  // Stokta mal kabul belgesinden alınan iade siparişe onaylı iade olarak işlenir (iş kuralı 8).
  const stockReturn: CommandHandlerRegistration<InboundReceipt & { readonly date: string }, void> = {
    command: RecordStockReturnToSupplier,
    access: O_RECORD,
    async handle(input, ctx) {
      // Satın almadan açılan iadenin çıkışı `purchase.return` kaynağıyla gelir ve zaten işlenmiştir.
      if (input.sourceType !== SOURCE) return
      const o = await deps.t.orders.lockForUpdate({ id: input.orderId })
      if (!o) throw new NotFoundError(__('{documentNo}: iadenin siparişi bulunamadı.', { documentNo: input.documentNo }))
      const left = await returnable(deps, o.id)
      const totals = new Map<string, string[]>()
      for (const l of input.lines) totals.set(l.lineId, [...(totals.get(l.lineId) ?? []), l.qty])
      const lines: Awaited<ReturnType<typeof buildLines>> = []
      const over: string[] = []
      for (const [lineId, qtys] of totals) {
        const found = left.get(lineId)
        if (!found) throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: o.number }))
        // Aynı mal satın almadan da iade edilmişse kalan kadarı işlenir.
        const total = qty(sumQty(qtys))
        const max = qty(found.left)
        const take = total.compare(max) > 0 ? max : total
        if (total.compare(max) > 0) over.push(__('satır {sequence}: {total} çıktı, {left} iade edilebilirdi', { sequence: found.line.sequence, total: qtyText(total), left: found.left }))
        if (take.isZero() || take.isNegative()) continue
        lines.push({ order_line_id: lineId, variant_id: found.line.variant_id, qty: qtyText(take), uom_code: found.line.uom_code, sequence: found.line.sequence })
      }
      if (over.length) await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Uyarı: {documentNo} stok iadesi, {over}.', { documentNo: input.documentNo, over: over.join('; ') }))
      if (!lines.length) return
      const now = ctx.now().toISOString()
      const row: ReturnRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RETURN_SEQUENCE.code),
        order_id: o.id,
        supplier_id: o.supplier_id,
        buyer_user_id: o.buyer_user_id,
        return_date: input.date,
        reason: sourceText('Stoktan yapılan iade: {documentNo}', { documentNo: input.documentNo }),
        status: 'confirmed',
        transfer_no: input.documentNo,
        from_quarantine: 0,
        confirmed_at: now,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.returns.insert(row)
      await writeLines(deps, ctx, row.id, lines)
      await recompute(deps, ctx, o.id, { strictTolerance: false })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('{documentNo} stok iadesi {number} olarak işlendi.', { documentNo: input.documentNo, number: row.number }))
      ctx.audit.resource(RETURN_RESOURCE, row.id)
    },
  }

  // İade emri stokta iptal edildi: mal çıkmadı, iade yalnızca çıkan miktar kadar geçerlidir.
  const stockCancelled: CommandHandlerRegistration<{ returnId: string; documentNo: string }, void> = {
    command: RecordReturnShipmentCancelled,
    access: O_RECORD,
    async handle(input, ctx) {
      const r = await deps.t.returns.lockForUpdate({ id: input.returnId })
      if (!r || r.status !== 'confirmed') return
      const shipped = await deps.warehouses.returnShipped(r.id)
      const lines = await deps.t.returnLines.find({ return_id: r.id })
      const kept = lines.filter((l) => shipped.has(l.id))
      if (kept.length)
        for (const l of lines) {
          if (shipped.has(l.id)) await deps.t.returnLines.update({ id: l.id }, { qty: shipped.get(l.id)! })
          else await deps.t.returnLines.delete({ id: l.id })
        }
      await deps.t.returns.updateVersioned({ id: r.id }, r.version, {
        ...(kept.length ? {} : { status: 'cancelled' as const }),
        updated_at: ctx.now().toISOString(),
      })
      await recompute(deps, ctx, r.order_id, { strictTolerance: false })
      await ctx.activity.note(
        RETURN_RESOURCE,
        r.id,
        sourceText('{documentNo} stokta iptal edildi; {count}. Bu iadeden fatura açıldıysa denetleyin.', { documentNo: input.documentNo, count: kept.length ? sourceText('iade çıkan miktara indirildi') : sourceText('iade iptal edildi') })
      )
      ctx.audit.resource(RETURN_RESOURCE, r.id, kept.length ? {} : { status: { before: 'confirmed', after: 'cancelled' } })
    },
  }

  return [create, update, confirm, cancel, remove, stockReturn, stockCancelled]
}
