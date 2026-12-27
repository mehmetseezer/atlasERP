/**
 * Satış iadesi (Modül Kitapçığı sales, iş kuralı 10): iade yalnızca sevk edilmiş miktar kadar
 * yapılabilir. Onaylanınca sipariş satırlarının iade miktarı yazılır ve
 * `sales.return-confirmed.v1` yayımlanır; stock iade girişini (sağlam → stok, hasarlı →
 * karantina) açar. İade faturası taslağı kullanıcı isteğiyle açılır (`return-invoicing.ts`).
 */
import { DomainError, NotFoundError, ValidationError, type Quantity, __, sourceText, translated } from '@atlas/kernel'
import {
  defineCommand,
  draftNumber,
  ID,
  InputReader,
  issueNumber,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CancelSalesReturn,
  ConfirmSalesReturn,
  CreateSalesReturn,
  DeleteSalesReturn,
  GetSalesReturn,
  ListReturnReasons,
  ListReturnableLines,
  ListSalesReturns,
  ReturnConfirmedV1,
  SaveReturnReason,
  UpdateSalesReturn,
  PageSalesReturns,
  type ReturnReasonDto,
  type ReturnStatusDto,
  type ReturnableLineDto,
  type SalesReturnDetailDto,
  type SalesReturnDto,
  type SalesReturnInput,
} from '../contracts/index.ts'
import { qty, qtyText } from '../domain/fulfilment.ts'
import { DATE, assertStatus, assertVisible, customerNames, documentScope, today, variantCodes, documentRule, customerSearch } from './documents.ts'
import { O_FULFIL, SETTINGS, type SalesDeps } from './deps.ts'
import { recompute } from './fulfilment.ts'
import type { InboundDelivery } from './ports/inbound.ts'
import type { OrderLineRow, ReturnLineRow, ReturnReasonRow, ReturnRow } from './rows.ts'

type Ctx = Omit<HandlerContext, 'publish'>

const p = (permission: string) => ({ permission }) as const
export const R_READ = p('sales.return.read')
const R_CREATE = p('sales.return.create')
const R_CONFIRM = p('sales.return.confirm')
export const RETURN_RESOURCE = 'sales.return'
export const RETURN_SEQUENCE = translated({
  code: 'sales.return',
  pattern: 'IA-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satış iadesi',
} as const)

const notFound = () => new NotFoundError(__('İade bulunamadı.'))

/** İade edilebilir: sevk edilen − onaylı iadeler (taslak iadeler sayılmaz). */
const returnable = (l: OrderLineRow) => qty(l.qty_delivered).subtract(qty(l.qty_returned))

export async function loadReturn(deps: SalesDeps, ctx: Ctx, id: string, lock = false): Promise<ReturnRow> {
  const row = lock ? await deps.t.returns.lockForUpdate({ id }) : await deps.t.returns.findOne({ id })
  if (!row) throw notFound()
  return assertVisible(ctx, deps.t, row, 'iade')
}

function toReturn(
  r: ReturnRow,
  orderNo: string,
  names: ReadonlyMap<string, { code: string; name: string }>
): SalesReturnDto {
  const c = names.get(r.customer_id)
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    orderId: r.order_id,
    orderNumber: orderNo,
    customerId: r.customer_id,
    customerCode: c?.code ?? '',
    customerName: c?.name ?? '',
    reasonId: r.reason_id,
    returnDate: r.return_date,
    refundMethod: r.refund_method,
    notes: r.notes,
    confirmedAt: r.confirmed_at,
    version: r.version,
  }
}

export async function returnDetail(deps: SalesDeps, ctx: Ctx, id: string): Promise<SalesReturnDetailDto> {
  const r = await loadReturn(deps, ctx, id)
  const [lines, codes, names, order] = await Promise.all([
    deps.t.returnLines.find({ return_id: id }, { orderBy: [['sequence', 'asc']] }),
    variantCodes(deps),
    customerNames(deps),
    deps.t.orders.findOne({ id: r.order_id }),
  ])
  return {
    ...toReturn(r, order?.number ?? '', names),
    lines: lines.map((l) => ({
      id: l.id,
      orderLineId: l.order_line_id,
      variantId: l.variant_id,
      variantCode: l.variant_id ? (codes.get(l.variant_id) ?? '') : '',
      description: l.description,
      qty: l.qty,
      uomCode: l.uom_code,
      condition: l.condition,
    })),
  }
}

function readReturn(input: unknown): SalesReturnInput {
  const r = new InputReader(input)
  const orderId = r.text('orderId', { required: true, pattern: ID }) ?? ''
  const returnDate = r.text('returnDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const reasonId = r.text('reasonId', { pattern: ID })
  const refundMethod = r.text('refundMethod')
  if (refundMethod && refundMethod !== 'credit_note' && refundMethod !== 'replacement')
    r.issues.push({ path: 'refundMethod', message: __('geçersiz') })
  const notes = r.text('notes', { max: 1000 })
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: Array<{ orderLineId: string; qty: string; condition: 'resellable' | 'damaged' }> = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
  else
    raw.forEach((item, i) => {
      const l = new InputReader(item)
      const orderLineId = l.text('orderLineId', { required: true, pattern: ID }) ?? ''
      const q = (l.text('qty', { required: true, max: 16 }) ?? '').replace(',', '.')
      if (q && !/^\d{1,12}(\.\d{1,3})?$/.test(q)) l.issues.push({ path: 'qty', message: __('en çok 3 ondalıklı miktar') })
      const condition = l.text('condition') || 'resellable'
      if (condition !== 'resellable' && condition !== 'damaged')
        l.issues.push({ path: 'condition', message: __('geçersiz') })
      for (const issue of l.issues) r.issues.push({ ...issue, path: `lines.${i}.${issue.path}` })
      lines.push({ orderLineId, qty: q, condition: condition as 'resellable' | 'damaged' })
    })
  r.done()
  return {
    orderId,
    ...(returnDate ? { returnDate } : {}),
    ...(reasonId ? { reasonId } : {}),
    ...(refundMethod ? { refundMethod: refundMethod as 'credit_note' | 'replacement' } : {}),
    ...(notes ? { notes } : {}),
    lines,
  }
}

/** Satırları sipariş satırlarına karşı denetler: sıfır miktarlı satır atılır, sınır aşılamaz. */
async function buildReturnLines(deps: SalesDeps, orderId: string, input: SalesReturnInput) {
  const orderLines = new Map((await deps.t.orderLines.find({ document_id: orderId })).map((l) => [l.id, l]))
  const issues: Array<{ path: string; message: string }> = []
  const lines: Array<Omit<ReturnLineRow, 'id' | 'company_id' | 'return_id'>> = []
  input.lines.forEach((l, i) => {
    if (qty(l.qty).isZero()) return
    const ol = orderLines.get(l.orderLineId)
    if (!ol || ol.type !== 'product') {
      issues.push({ path: `lines.${i}.orderLineId`, message: __('siparişte böyle bir ürün satırı yok') })
      return
    }
    const max = returnable(ol)
    if (qty(l.qty).compare(max) > 0) {
      issues.push({
        path: `lines.${i}.qty`,
        message: __('en çok {max} iade edilebilir (sevk edilen {qty_delivered})', { max: qtyText(max), qty_delivered: ol.qty_delivered }),
      })
      return
    }
    lines.push({
      order_line_id: ol.id,
      variant_id: ol.variant_id,
      description: ol.description,
      qty: qtyText(qty(l.qty)),
      uom_code: ol.uom_code,
      condition: l.condition ?? 'resellable',
      sequence: ol.sequence,
    })
  })
  if (issues.length) throw new ValidationError(__('İade miktarları geçersiz.'), issues)
  if (lines.length === 0)
    throw new ValidationError(__('En az bir satırda iade miktarı girin.'), [{ path: 'lines', message: __('boş') }])
  return lines
}

async function writeLines(
  deps: SalesDeps,
  ctx: Ctx,
  returnId: string,
  lines: ReadonlyArray<Omit<ReturnLineRow, 'id' | 'company_id' | 'return_id'>>
) {
  await deps.t.returnLines.delete({ return_id: returnId })
  for (const l of lines)
    await deps.t.returnLines.insert({ id: ctx.newId(), company_id: ctx.companyId!, return_id: returnId, ...l })
}

async function assertReason(deps: SalesDeps, reasonId: string | undefined) {
  if (!reasonId) return
  const reason = await deps.t.returnReasons.findOne({ id: reasonId })
  if (!reason || reason.is_active !== 1)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'reasonId', message: __('iade nedeni bulunamadı') }])
}

const toReason = (r: ReturnReasonRow): ReturnReasonDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  isActive: r.is_active === 1,
  version: r.version,
})

function idVersion(input: unknown) {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  return { r, id, version }
}

/** İç komut: stokta sevk belgesinden alınan müşteri iadesini siparişe işler (olay tüketicisi çağırır). */
export const RecordStockReturn = defineCommand<InboundDelivery, void>('sales.record-stock-return.v1')

export function returnQueryHandlers(deps: SalesDeps) {
  const list: QueryHandlerRegistration<{ orderId?: string; status?: ReturnStatusDto }, SalesReturnDto[]> = {
    query: ListSalesReturns,
    access: R_READ,
    async handle(input, ctx) {
      const where = {
        ...(input?.orderId ? { order_id: input.orderId } : {}),
        ...(input?.status ? { status: input.status } : {}),
      }
      const [rows, names, orders, scope] = await Promise.all([
        deps.t.returns.find(where, {
          orderBy: [
            ['return_date', 'desc'],
            ['number', 'desc'],
          ],
        }),
        customerNames(deps),
        deps.t.orders.find({}),
        documentScope(ctx, deps.t),
      ])
      const orderNo = new Map(orders.map((o) => [o.id, o.number]))
      return rows.filter(scope).map((r) => toReturn(r, orderNo.get(r.order_id) ?? '', names))
    },
  }
  const page: QueryHandlerRegistration<{ status?: ReturnRow['status'] } & { grid: PageRequest }, PageResult<SalesReturnDto>> = {
    query: PageSalesReturns,
    access: R_READ,
    async handle(input, ctx) {
      const found = await tablePage<ReturnRow>(
        deps.t.returns,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RETURN_RESOURCE) } }], open: [{ status: 'draft' }] },
          where: input.status ? { status: input.status } : {},
          anyOf: [await documentRule(ctx, deps.t)],
          orderBy: [
            ['return_date', 'desc'],
            ['number', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        {
          number: 'number',
          customer: customerSearch(deps).customer,
          order: async ({ term }) => [
            { order_id: { in: (await deps.t.orders.select({ where: { number: { startsWith: term } } })).map((o) => o.id) } },
          ],
        }
      )
      const [names, orders] = await Promise.all([
        customerNames(deps, found.rows.map((r) => r.customer_id)),
        deps.t.orders.select({ where: { id: { in: found.rows.map((r) => r.order_id) } } }),
      ])
      const orderNo = new Map(orders.map((o) => [o.id, o.number]))
      return { ...found, rows: found.rows.map((r) => toReturn(r, orderNo.get(r.order_id) ?? '', names)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SalesReturnDetailDto> = {
    query: GetSalesReturn,
    access: R_READ,
    handle: (input, ctx) => returnDetail(deps, ctx, input.id),
  }
  const returnableLines: QueryHandlerRegistration<{ orderId: string }, ReturnableLineDto[]> = {
    query: ListReturnableLines,
    access: R_READ,
    async handle(input, ctx) {
      const order = await deps.t.orders.findOne({ id: input.orderId })
      if (!order) throw new NotFoundError(__('Sipariş bulunamadı.'))
      await assertVisible(ctx, deps.t, order, __('sipariş'))
      const [lines, codes] = await Promise.all([
        deps.t.orderLines.find({ document_id: order.id }, { orderBy: [['sequence', 'asc']] }),
        variantCodes(deps),
      ])
      return lines
        .filter((l) => l.type === 'product' && !qty(l.qty_delivered).isZero())
        .map((l) => ({
          orderLineId: l.id,
          sequence: l.sequence,
          variantId: l.variant_id!,
          variantCode: codes.get(l.variant_id!) ?? '',
          description: l.description,
          uomCode: l.uom_code,
          qtyDelivered: l.qty_delivered,
          qtyReturned: l.qty_returned,
          qtyReturnable: qtyText(returnable(l)),
        }))
    },
  }
  const reasons: QueryHandlerRegistration<{ includeInactive?: boolean }, ReturnReasonDto[]> = {
    query: ListReturnReasons,
    access: R_READ,
    handle: async (input) =>
      (await deps.t.returnReasons.find({}, { orderBy: [['name', 'asc']] }))
        .filter((r) => input?.includeInactive || r.is_active === 1)
        .map(toReason),
  }
  return [list, page, get, returnableLines, reasons]
}

export function returnCommandHandlers(deps: SalesDeps) {
  const create: CommandHandlerRegistration<SalesReturnInput, SalesReturnDetailDto> = {
    command: CreateSalesReturn,
    access: R_CREATE,
    validate: readReturn,
    async handle(input, ctx) {
      const order = await deps.t.orders.lockForUpdate({ id: input.orderId })
      if (!order) throw new NotFoundError(__('Sipariş bulunamadı.'))
      await assertVisible(ctx, deps.t, order, __('sipariş'))
      if (order.status !== 'confirmed' && order.status !== 'done')
        throw new ValidationError(__('Yalnızca onaylı ya da tamamlanmış siparişten iade açılabilir.'), [])
      await assertReason(deps, input.reasonId)
      const lines = await buildReturnLines(deps, order.id, input)
      const id = ctx.newId()
      const now = ctx.now().toISOString()
      const row: ReturnRow = {
        id,
        company_id: ctx.companyId!,
        number: draftNumber(id),
        order_id: order.id,
        customer_id: order.customer_id,
        sales_rep_user_id: order.sales_rep_user_id,
        reason_id: input.reasonId ?? null,
        return_date: input.returnDate ?? today(ctx),
        refund_method: input.refundMethod ?? 'credit_note',
        status: 'draft',
        notes: input.notes ?? '',
        confirmed_at: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.returns.insert(row)
      await writeLines(deps, ctx, row.id, lines)
      ctx.audit.resource(RETURN_RESOURCE, row.id)
      return returnDetail(deps, ctx, row.id)
    },
  }

  const update: CommandHandlerRegistration<SalesReturnInput & { id: string; version: number }, SalesReturnDetailDto> = {
    command: UpdateSalesReturn,
    access: R_CREATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { ...readReturn(input), id, version }
    },
    async handle(input, ctx) {
      const row = await loadReturn(deps, ctx, input.id, true)
      assertStatus(['draft'], row.status, __('Yalnızca taslak iade düzenlenebilir.'))
      await assertReason(deps, input.reasonId)
      const lines = await buildReturnLines(deps, row.order_id, input)
      await deps.t.returns.updateVersioned({ id: row.id }, input.version, {
        reason_id: input.reasonId ?? null,
        return_date: input.returnDate ?? row.return_date,
        refund_method: input.refundMethod ?? row.refund_method,
        notes: input.notes ?? '',
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, row.id, lines)
      ctx.audit.resource(RETURN_RESOURCE, row.id)
      return returnDetail(deps, ctx, row.id)
    },
  }

  const confirm: CommandHandlerRegistration<{ id: string; version: number }, SalesReturnDetailDto> = {
    command: ConfirmSalesReturn,
    access: R_CONFIRM,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const draft = await loadReturn(deps, ctx, input.id, true)
      assertStatus(['draft'], draft.status, __('Yalnızca taslak iade onaylanabilir.'))
      const row = { ...draft, number: await issueNumber(draft.number, () => ctx.sequences.next(RETURN_SEQUENCE.code)) }
      await deps.t.orders.lockForUpdate({ id: row.order_id })
      const lines = await deps.t.returnLines.find({ return_id: row.id }, { orderBy: [['sequence', 'asc']] })
      // Onay anında yeniden denetlenir: aynı satır için başka iade araya girmiş olabilir.
      await buildReturnLines(deps, row.order_id, {
        orderId: row.order_id,
        lines: lines.map((l) => ({ orderLineId: l.order_line_id, qty: l.qty, condition: l.condition })),
      })
      for (const l of lines) {
        const ol = (await deps.t.orderLines.findOne({ id: l.order_line_id }))!
        await deps.t.orderLines.update({ id: ol.id }, { qty_returned: qtyText(qty(ol.qty_returned).add(qty(l.qty))) })
      }
      const now = ctx.now().toISOString()
      await deps.t.returns.updateVersioned({ id: row.id }, input.version, {
        number: row.number,
        status: 'confirmed',
        confirmed_at: now,
        updated_at: now,
      })
      // İade faturalanacak miktarı ve sipariş durumunu değiştirir (iş kuralı 8).
      await recompute(deps, ctx, row.order_id)
      const order = (await deps.t.orders.findOne({ id: row.order_id }))!
      ctx.publish(ReturnConfirmedV1, {
        returnId: row.id,
        number: row.number,
        orderId: row.order_id,
        customerId: row.customer_id,
        refundMethod: row.refund_method,
        lines: lines.map((l) => ({
          orderLineId: l.order_line_id,
          variantId: l.variant_id!,
          qty: l.qty,
          uomCode: l.uom_code ?? '',
          condition: l.condition,
        })),
      })
      await ctx.activity.note('sales.order', order.id, sourceText('{number} iadesi onaylandı ({count} satır).', { number: row.number, count: lines.length }))
      // İş kuralı 10: sağlam iade stoka, hasarlı iade karantinaya girer (stock kuruluysa).
      if (deps.modules.has('stock')) {
        const receipt = await deps.stock.receiveReturn({
          returnId: row.id,
          returnNo: row.number,
          customerId: row.customer_id,
          date: today(ctx),
          warehouseId: order.warehouse_id,
          lines: lines.map((l) => ({
            lineId: l.id,
            variantId: l.variant_id!,
            qty: l.qty,
            uomCode: l.uom_code ?? '',
            damaged: l.condition === 'damaged',
          })),
        })
        if (receipt)
          await ctx.activity.note('sales.order', order.id, sourceText('{number} iadesi için stok girişi {receipt} açıldı.', { number: row.number, receipt }))
      }
      ctx.audit.resource(RETURN_RESOURCE, row.id, { status: { before: row.status, after: 'confirmed' } })
      return returnDetail(deps, ctx, row.id)
    },
  }

  const stockReturn: CommandHandlerRegistration<InboundDelivery, void> = {
    command: RecordStockReturn,
    access: O_FULFIL,
    async handle(input, ctx) {
      // Satıştan açılan iadenin girişi `sales.return` kaynağıyla gelir ve zaten işlenmiştir.
      if (input.sourceType !== 'sales.order') return
      const order = await deps.t.orders.lockForUpdate({ id: input.orderId })
      if (!order) throw new NotFoundError(__('{documentNo}: iadenin siparişi bulunamadı.', { documentNo: input.documentNo }))
      const orderLines = new Map((await deps.t.orderLines.find({ document_id: order.id })).map((l) => [l.id, l]))
      const totals = new Map<string, Quantity>()
      for (const l of input.lines) totals.set(l.lineId, (totals.get(l.lineId) ?? qty('0')).add(qty(l.qty)))
      const lines: Array<Omit<ReturnLineRow, 'id' | 'company_id' | 'return_id'>> = []
      const over: string[] = []
      for (const [lineId, total] of totals) {
        const ol = orderLines.get(lineId)
        if (!ol) throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: order.number }))
        // Aynı mal satıştan da iade edilmişse kalan kadarı işlenir.
        const max = returnable(ol)
        const take = total.compare(max) > 0 ? max : total
        if (total.compare(max) > 0)
          over.push(__('satır {sequence}: {total} geldi, {max} iade edilebilirdi', { sequence: ol.sequence, total: qtyText(total), max: qtyText(max) }))
        if (take.isZero() || take.isNegative()) continue
        lines.push({
          order_line_id: ol.id,
          variant_id: ol.variant_id,
          description: ol.description,
          qty: qtyText(take),
          uom_code: ol.uom_code,
          condition: 'resellable',
          sequence: ol.sequence,
        })
        await deps.t.orderLines.update({ id: ol.id }, { qty_returned: qtyText(qty(ol.qty_returned).add(take)) })
      }
      if (over.length)
        await ctx.activity.note('sales.order', order.id, sourceText('Uyarı: {documentNo} stok iadesi, {over}.', { documentNo: input.documentNo, over: over.join('; ') }))
      if (!lines.length) return
      const now = ctx.now().toISOString()
      const row: ReturnRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RETURN_SEQUENCE.code),
        order_id: order.id,
        customer_id: order.customer_id,
        sales_rep_user_id: order.sales_rep_user_id,
        reason_id: null,
        return_date: input.date,
        refund_method: 'credit_note',
        status: 'confirmed',
        notes: sourceText('Stoktan alınan iade: {documentNo}', { documentNo: input.documentNo }),
        confirmed_at: now,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.returns.insert(row)
      await writeLines(deps, ctx, row.id, lines)
      await recompute(deps, ctx, order.id)
      await ctx.activity.note('sales.order', order.id, sourceText('{documentNo} stok iadesi {number} olarak işlendi.', { documentNo: input.documentNo, number: row.number }))
      ctx.audit.resource(RETURN_RESOURCE, row.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number }, SalesReturnDetailDto> = {
    command: CancelSalesReturn,
    access: R_CREATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const row = await loadReturn(deps, ctx, input.id, true)
      assertStatus(
        ['draft'],
        row.status,
        __('Yalnızca taslak iade iptal edilebilir; onaylı iade stok ve faturaya işlenmiştir.')
      )
      await deps.t.returns.updateVersioned({ id: row.id }, input.version, {
        status: 'cancelled',
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(RETURN_RESOURCE, row.id, { status: { before: row.status, after: 'cancelled' } })
      return returnDetail(deps, ctx, row.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSalesReturn,
    access: R_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await loadReturn(deps, ctx, input.id, true)
      assertStatus(['draft', 'cancelled'], row.status, __('Yalnızca taslak veya iptal edilmiş iade silinebilir.'))
      await deps.t.returnLines.delete({ return_id: row.id })
      await deps.t.returns.delete({ id: row.id })
      ctx.audit.resource(RETURN_RESOURCE, row.id, { number: { before: row.number } })
    },
  }

  const saveReason: CommandHandlerRegistration<
    { id?: string; version?: number; code: string; name: string; isActive?: boolean },
    ReturnReasonDto
  > = {
    command: SaveReturnReason,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      const version = r.int('version', { min: 1 })
      const code =
        r.text('code', {
          required: true,
          max: 20,
          pattern: /^[A-Z0-9_-]+$/,
          patternMessage: __('büyük harf, rakam, - _'),
        }) ?? ''
      const name = r.text('name', { required: true, max: 100 }) ?? ''
      const isActive = r.bool('isActive') ?? true
      if (id && version === undefined) r.issues.push({ path: 'version', message: __('zorunlu') })
      r.done()
      return { ...(id ? { id, version: version! } : {}), code, name, isActive }
    },
    async handle(input, ctx) {
      const clash = await deps.t.returnReasons.findOne({ code: input.code })
      if (clash && clash.id !== input.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
      const now = ctx.now().toISOString()
      if (input.id) {
        const row = await deps.t.returnReasons.lockForUpdate({ id: input.id })
        if (!row) throw new NotFoundError(__('İade nedeni bulunamadı.'))
        await deps.t.returnReasons.updateVersioned({ id: row.id }, input.version!, {
          code: input.code,
          name: input.name,
          is_active: input.isActive === false ? 0 : 1,
          updated_at: now,
        })
        ctx.audit.resource('sales.return-reason', row.id)
        return toReason((await deps.t.returnReasons.findOne({ id: row.id }))!)
      }
      const row: ReturnReasonRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.returnReasons.insert(row)
      ctx.audit.resource('sales.return-reason', row.id)
      return toReason(row)
    },
  }

  return [create, update, confirm, stockReturn, cancel, remove, saveReason]
}
