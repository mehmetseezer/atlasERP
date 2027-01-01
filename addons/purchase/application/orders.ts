/**
 * Satın alma siparişi (Modül Kitapçığı 15.5 "Durum makinesi · Sipariş", iş kuralları 1, 2, 9):
 * taslak → (onay kuralı varsa) onay bekliyor → onaylı → tamamlandı; kabul ve fatura yoksa iptal.
 * Mal kabul emri, kabul ve fatura takibi sonraki dilimlerdedir.
 */
import { AuthorizationError, DomainError, NotFoundError, ValidationError, convertMoney, __, sourceText, translated } from '@atlas/kernel'
import {
  defineCommand,
  draftNumber,
  ID,
  InputReader,
  issueNumber,
  matchesAny,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  CancelPurchaseOrder,
  ClosePurchaseOrder,
  ConfirmPurchaseOrder,
  CreatePurchaseOrder,
  DeletePurchaseOrder,
  ExportPurchaseOrders,
  GetOpenPurchaseQty,
  GetPurchaseOrder,
  ListPurchaseOrders,
  PurchaseOrderCancelledV1,
  PurchaseOrderConfirmedV1,
  SavePurchaseOrderLines,
  UpdatePurchaseOrder,
  PagePurchaseOrders,
  type PurchaseOrderDetailDto,
  type PurchaseOrderDto,
  type PurchaseOrderFilter,
  type PurchaseOrderInput,
  type PurchaseOrderLineDto,
  type PurchaseOrderLineInput,
  type PurchaseMoveDto,
} from '../contracts/index.ts'
import { dueDate, isLateOrder } from '../domain/progress.ts'
import { ORDER_ACTIONS, cancelBlocker, qty, qtyText, type DocumentTotals } from '../domain/purchase.ts'
import {
  APPROVAL_ORDER,
  DATE,
  LOCAL_CURRENCY,
  ORDER_RESOURCE,
  ORDER_SEQUENCE,
  O_CANCEL,
  O_CLOSE,
  O_CONFIRM,
  O_CREATE,
  O_DELETE,
  O_EXPORT,
  O_READ,
  O_RECORD,
  O_UPDATE,
  READ_ALL,
  today,
  type PurchaseDeps,
} from './deps.ts'
import { buildLines, lineInput, readLines, type BuiltLine } from './lines.ts'
import type { SupplierRef } from './ports/catalog.ts'
import type { MoveRow, OrderLineRow, OrderRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { activeAgreement, supplierNames, variantNames, supplierSearch } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Names = ReadonlyMap<string, { code: string; name: string }>

export const orderLink = (id: string) => `/purchase/orders/${id}`

// --- Dönüşümler --------------------------------------------------------------------------------

export function toOrder(o: OrderRow, names: Names, day: string): PurchaseOrderDto {
  const s = names.get(o.supplier_id)
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    supplierId: o.supplier_id,
    supplierCode: s?.code ?? '',
    supplierName: s?.name ?? '',
    contactPersonId: o.contact_person_id,
    orderDate: o.order_date,
    expectedDate: o.expected_date,
    currencyCode: o.currency_code,
    rate: o.rate,
    paymentTermId: o.payment_term_id,
    incoterm: o.incoterm,
    warehouseId: o.warehouse_id,
    buyerUserId: o.buyer_user_id,
    agreementId: o.agreement_id,
    rfqId: o.rfq_id,
    supplierRef: o.supplier_ref,
    billPolicy: o.bill_policy,
    receiptStatus: o.receipt_status,
    billStatus: o.bill_status,
    approvalRequestId: o.approval_request_id,
    approvalReason: o.approval_reason,
    cancelReason: o.cancel_reason,
    confirmedAt: o.confirmed_at,
    sentAt: o.sent_at,
    sentTo: o.sent_to,
    acknowledgedAt: o.acknowledged_at,
    promisedDate: o.promised_date,
    isLate: isLateOrder({ status: o.status, receiptStatus: o.receipt_status, dueDate: dueDate(o) }, day),
    totals: {
      subtotal: o.subtotal,
      discount: o.discount_total,
      tax: o.tax_total,
      withholding: o.withholding_total,
      total: o.total,
      totalLocal: o.total_local,
    },
    notesSupplier: o.notes_supplier,
    notesInternal: o.notes_internal,
    version: o.version,
    createdAt: o.created_at,
  }
}

export const toLine = (l: OrderLineRow, variants: Names): PurchaseOrderLineDto => ({
  id: l.id,
  sequence: l.sequence,
  variantId: l.variant_id,
  variantCode: variants.get(l.variant_id)?.code ?? '',
  supplierProductCode: l.supplier_product_code,
  description: l.description,
  qtyOrdered: l.qty_ordered,
  qtyReceived: l.qty_received,
  qtyBilled: l.qty_billed,
  qtyReturned: l.qty_returned,
  uomCode: l.uom_code,
  unitPrice: l.unit_price,
  priceSource: l.price_source,
  discount: l.discount,
  taxRate: l.tax_rate,
  withholdingCode: l.withholding_code,
  gross: l.line_gross,
  discountAmount: l.line_discount,
  subtotal: l.line_subtotal,
  tax: l.line_tax,
  withholding: l.line_withholding,
  total: l.line_total,
  expectedDate: l.expected_date,
  requisitionLineId: l.requisition_line_id,
})

// --- Kayıt kuralı "kendi siparişleri" (15.9) ---------------------------------------------------

type ScopeCtx = Pick<HandlerContext, 'principal' | 'can'>
type Owned = { readonly buyer_user_id: string | null }

export async function orderRule(ctx: ScopeCtx): Promise<Array<TableFilter<Owned>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ buyer_user_id: null }, ...(me ? [{ buyer_user_id: me }] : [])]
}
/** Aynı kural, okunmuş siparişte */
export async function orderScope(ctx: ScopeCtx): Promise<(row: Owned) => boolean> {
  const rule = await orderRule(ctx)
  return (row) => matchesAny<Owned>(rule, row)
}

async function assertVisible<R extends Owned>(ctx: ScopeCtx, row: R): Promise<R> {
  if (!(await orderScope(ctx))(row))
    throw new AuthorizationError(__('Bu sipariş başka bir alıcıya ait; görme yetkiniz yok.'))
  return row
}

export function assertStatus(allowed: readonly string[], status: string, message: string): void {
  if (!allowed.includes(status)) throw new DomainError(message)
}

const notFound = () => new NotFoundError(__('Satın alma siparişi bulunamadı.'))

export async function loadOrder(deps: PurchaseDeps, ctx: ScopeCtx, id: string, lock = false): Promise<OrderRow> {
  const row = lock ? await deps.t.orders.lockForUpdate({ id }) : await deps.t.orders.findOne({ id })
  if (!row) throw notFound()
  return assertVisible(ctx, row)
}

export const orderLines = (deps: PurchaseDeps, orderId: string) =>
  deps.t.orderLines.find({ order_id: orderId }, { orderBy: [['sequence', 'asc']] })

export const toMoveDto = (m: MoveRow): PurchaseMoveDto => ({
  id: m.id,
  kind: m.kind,
  lineId: m.order_line_id,
  sourceType: m.source_type,
  sourceNo: m.source_no,
  qty: m.qty,
  unitPrice: m.unit_price,
  cancelled: m.is_cancelled === 1,
  at: m.created_at,
})

export async function orderDetail(deps: PurchaseDeps, ctx: ScopeCtx & { now(): Date }, id: string): Promise<PurchaseOrderDetailDto> {
  const o = await loadOrder(deps, ctx, id)
  const [lines, suppliers, variants, moves] = await Promise.all([
    orderLines(deps, id),
    supplierNames(deps),
    variantNames(deps),
    deps.t.moves.find({ order_id: id }, { orderBy: [['created_at', 'asc']] }),
  ])
  return { ...toOrder(o, suppliers, today(ctx)), lines: lines.map((l) => toLine(l, variants)), moves: moves.map(toMoveDto) }
}

// --- Başlık ------------------------------------------------------------------------------------

function readHeader(input: unknown, withLines: boolean): PurchaseOrderInput {
  const r = new InputReader(input)
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const id = (path: string) => r.text(path, { pattern: ID })
  const value: Record<string, unknown> = { supplierId: r.text('supplierId', { required: true, pattern: ID }) ?? '' }
  const put = (k: string, v: string | undefined) => {
    if (v) value[k] = v
  }
  put('contactPersonId', id('contactPersonId'))
  put('orderDate', date('orderDate'))
  put('expectedDate', date('expectedDate'))
  put('currencyCode', r.text('currencyCode', { pattern: /^[A-Z]{3}$/ }))
  put('paymentTermId', id('paymentTermId'))
  put('incoterm', r.text('incoterm', { pattern: /^[A-Z]{3}$/ }))
  put('warehouseId', id('warehouseId'))
  put('buyerUserId', id('buyerUserId'))
  put('supplierRef', r.text('supplierRef', { max: 60 }))
  put('notesSupplier', r.text('notesSupplier', { max: 2000 }))
  put('notesInternal', r.text('notesInternal', { max: 2000 }))
  const policy = r.text('billPolicy')
  if (policy && policy !== 'received' && policy !== 'ordered')
    r.issues.push({ path: 'billPolicy', message: __('geçersiz') })
  else put('billPolicy', policy)
  if (withLines) {
    const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
    if (lines.length) value.lines = lines
  }
  r.done()
  return value as unknown as PurchaseOrderInput
}

type ResolvedHeader = Pick<
  OrderRow,
  | 'supplier_id'
  | 'contact_person_id'
  | 'order_date'
  | 'expected_date'
  | 'currency_code'
  | 'rate'
  | 'payment_term_id'
  | 'incoterm'
  | 'warehouse_id'
  | 'buyer_user_id'
  | 'supplier_ref'
  | 'notes_supplier'
  | 'notes_internal'
>

/**
 * Başlığı tamamlar ve denetler. Boş bırakılan para birimi, ödeme ve teslim koşulu tedarikçi
 * kartından, alıcı işlemi yapan kullanıcıdan gelir; kur belge tarihindeki kurdur.
 */
async function resolveHeader(
  deps: PurchaseDeps,
  ctx: Ctx,
  input: PurchaseOrderInput
): Promise<{ header: ResolvedHeader; supplier: SupplierRef }> {
  const issues: InputIssue[] = []
  const supplier = await deps.partners.get(input.supplierId)
  if (!supplier) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'supplierId', message: __('cari bulunamadı') }])
  if (!supplier.isActive) issues.push({ path: 'supplierId', message: __('pasif cari seçilemez') })
  if (!supplier.isSupplier) issues.push({ path: 'supplierId', message: __('cari tedarikçi rolünde değil') })
  const date = input.orderDate ?? today(ctx)
  const currency = input.currencyCode ?? supplier.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  let rate = '1'
  if (currency !== LOCAL_CURRENCY) {
    const found = await deps.refs.rate(currency, date)
    if (found) rate = found
    else issues.push({ path: 'currencyCode', message: __('{date} için {currency} kuru yok; önce kuru girin', { date, currency }) })
  }
  if (input.expectedDate && input.expectedDate < date)
    issues.push({ path: 'expectedDate', message: __('sipariş tarihinden önce olamaz') })
  if (input.contactPersonId && !supplier.people.some((p) => p.id === input.contactPersonId))
    issues.push({ path: 'contactPersonId', message: __('bu carinin ilgili kişisi değil') })
  if (input.paymentTermId && !(await deps.refs.paymentTerms()).some((t) => t.id === input.paymentTermId))
    issues.push({ path: 'paymentTermId', message: __('ödeme koşulu bulunamadı') })
  if (input.incoterm && !(await deps.refs.incoterms()).some((t) => t.code === input.incoterm))
    issues.push({ path: 'incoterm', message: __('teslim koşulu bulunamadı') })
  if (input.buyerUserId && !(await deps.refs.users()).some((u) => u.id === input.buyerUserId))
    issues.push({ path: 'buyerUserId', message: __('kullanıcı bulunamadı') })
  if (input.warehouseId) {
    if (!deps.modules.has('stock')) issues.push({ path: 'warehouseId', message: __('stok modülü kurulu değil') })
    else if (!(await deps.warehouses.list()).some((w) => w.id === input.warehouseId))
      issues.push({ path: 'warehouseId', message: __('etkin depo bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return {
    supplier,
    header: {
      supplier_id: supplier.id,
      contact_person_id:
        input.contactPersonId ?? supplier.people.find((p) => p.isPrimary)?.id ?? supplier.people[0]?.id ?? null,
      order_date: date,
      expected_date: input.expectedDate ?? '',
      currency_code: currency,
      rate,
      payment_term_id: input.paymentTermId ?? supplier.paymentTermId,
      incoterm: input.incoterm ?? supplier.incoterm,
      warehouse_id: input.warehouseId ?? null,
      buyer_user_id: input.buyerUserId ?? ctx.principal?.userId ?? null,
      supplier_ref: input.supplierRef ?? '',
      notes_supplier: input.notesSupplier ?? '',
      notes_internal: input.notesInternal ?? '',
    },
  }
}

export function totalsPatch(totals: DocumentTotals, currency: string, rate: string) {
  const local = currency === LOCAL_CURRENCY ? totals.total : convertMoney(totals.total, rate, LOCAL_CURRENCY)
  return {
    subtotal: totals.subtotal.toDecimalString(),
    discount_total: totals.discount.toDecimalString(),
    tax_total: totals.tax.toDecimalString(),
    withholding_total: totals.withheld.toDecimalString(),
    total: totals.total.toDecimalString(),
    total_local: local.toDecimalString(),
  }
}

async function computeLines(
  deps: PurchaseDeps,
  header: { supplier_id: string; currency_code: string; order_date: string },
  lines: readonly PurchaseOrderLineInput[],
  orderId?: string
) {
  const built = await buildLines(
    deps,
    {
      supplierId: header.supplier_id,
      currency: header.currency_code,
      date: header.order_date,
      ...(orderId ? { orderId } : {}),
    },
    lines
  )
  if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
  return built
}

/** Satırlardan biri sözleşme fiyatıyla açıldıysa siparişin bağlı olduğu çerçeve sözleşme. */
async function agreementOf(
  deps: PurchaseDeps,
  header: { supplier_id: string; currency_code: string; order_date: string },
  lines: readonly BuiltLine[]
): Promise<string | undefined> {
  if (!lines.some((l) => l.row.price_source === 'agreement')) return undefined
  return (await activeAgreement(deps, header.supplier_id, header.currency_code, header.order_date))?.id
}

/**
 * Satırlar her kayıtta yeni kimlikle yazılır; talep satırlarının bağı aynı ürünün yeni satırına taşınır. Üründen hiç satır
 * kalmadıysa talep satırı serbest kalır; serbest kalan taleplerin kimlikleri döner.
 */
async function writeLines(deps: PurchaseDeps, ctx: Ctx, orderId: string, lines: readonly BuiltLine[]): Promise<string[]> {
  const linked = await deps.t.requisitionLines.find({ order_id: orderId })
  const before = linked.length ? new Map((await orderLines(deps, orderId)).map((l) => [l.id, l])) : new Map<string, OrderLineRow>()
  await deps.t.orderLines.delete({ order_id: orderId })
  const written: Array<{ id: string; row: BuiltLine['row'] }> = []
  for (const l of lines) {
    const id = ctx.newId()
    written.push({ id, row: l.row })
    await deps.t.orderLines.insert({
      ...l.row,
      id,
      company_id: ctx.companyId!,
      order_id: orderId,
      qty_received: '0',
      qty_billed: '0',
      qty_returned: '0',
      qty_waived: '0',
    })
  }
  const released = new Set<string>()
  for (const r of linked) {
    const old = r.order_line_id ? before.get(r.order_line_id) : undefined
    const next =
      written.find((w) => w.row.requisition_line_id === r.id) ??
      written.find((w) => w.row.variant_id === old?.variant_id && w.row.uom_code === old.uom_code) ??
      written.find((w) => w.row.variant_id === old?.variant_id)
    await deps.t.requisitionLines.update({ id: r.id }, next ? { order_line_id: next.id } : { order_id: null, order_line_id: null, rfq_line_id: null })
    if (!next) released.add(r.requisition_id)
  }
  return [...released]
}

const ref = (input: unknown, extra?: (r: InputReader) => Record<string, unknown>) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  const more = extra?.(r) ?? {}
  r.done()
  return { id, version, ...more }
}

// --- Onay ve onaylı duruma geçiş ---------------------------------------------------------------

/** İç komut: base onay olayı sonucunu siparişe işler (yalnızca olay tüketicisi çağırır). */
export const ApplyPurchaseOrderApproval = defineCommand<
  { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
  void
>('purchase.apply-order-approval.v1')

/** Durum geçişlerinden sonraki adımlar (mal kabul emri açma ve iptali) buraya bağlanır. */
export interface OrderHooks {
  confirmed?(deps: PurchaseDeps, ctx: HandlerContext, o: OrderRow, lines: readonly OrderLineRow[]): Promise<void>
  cancelled?(deps: PurchaseDeps, ctx: HandlerContext, o: OrderRow): Promise<void>
  closed?(deps: PurchaseDeps, ctx: HandlerContext, o: OrderRow): Promise<void>
  deleted?(deps: PurchaseDeps, ctx: HandlerContext, o: OrderRow): Promise<void>
  /** Satırı siparişten çıkarılan talepler */
  released?(deps: PurchaseDeps, ctx: HandlerContext, o: OrderRow, requisitionIds: readonly string[]): Promise<void>
}

/** Birden çok kanca kümesini sırayla çalıştırır. */
export function combineHooks(...sets: readonly OrderHooks[]): OrderHooks {
  return {
    async confirmed(deps, ctx, o, lines) {
      for (const h of sets) await h.confirmed?.(deps, ctx, o, lines)
    },
    async cancelled(deps, ctx, o) {
      for (const h of sets) await h.cancelled?.(deps, ctx, o)
    },
    async closed(deps, ctx, o) {
      for (const h of sets) await h.closed?.(deps, ctx, o)
    },
    async deleted(deps, ctx, o) {
      for (const h of sets) await h.deleted?.(deps, ctx, o)
    },
    async released(deps, ctx, o, requisitionIds) {
      for (const h of sets) await h.released?.(deps, ctx, o, requisitionIds)
    },
  }
}

/** İş kuralı 9: tedarikçinin risk durumu `blocked` ise sipariş onaylanamaz. */
async function assertSupplierOpen(deps: PurchaseDeps, o: OrderRow) {
  const supplier = await deps.partners.get(o.supplier_id)
  if (!supplier) throw new ValidationError(__('Siparişin tedarikçisi bulunamadı.'), [])
  if (supplier.riskStatus === 'blocked')
    throw new ValidationError(__('{name} risk durumu "Bloke"; sipariş onaylanamaz.', { name: supplier.name }), [])
  if (!supplier.isActive) throw new ValidationError(__('{name} pasif; sipariş onaylanamaz.', { name: supplier.name }), [])
}

async function markConfirmed(deps: PurchaseDeps, ctx: HandlerContext, id: string, before: string, hooks: OrderHooks) {
  const o = await deps.t.orders.lockForUpdate({ id })
  if (!o) throw notFound()
  const lines = await orderLines(deps, id)
  const now = ctx.now().toISOString()
  await deps.t.orders.update({ id }, { status: 'confirmed', confirmed_at: o.confirmed_at || now, updated_at: now })
  ctx.publish(PurchaseOrderConfirmedV1, {
    orderId: o.id,
    number: o.number,
    supplierId: o.supplier_id,
    currencyCode: o.currency_code,
    total: o.total,
    expectedDate: o.expected_date,
    warehouseId: o.warehouse_id,
    lines: lines.map((l) => ({
      lineId: l.id,
      variantId: l.variant_id,
      qty: l.qty_ordered,
      uomCode: l.uom_code,
      unitPrice: l.unit_price,
      expectedDate: l.expected_date || o.expected_date,
    })),
  })
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before, after: 'confirmed' } })
  await hooks.confirmed?.(deps, ctx, { ...o, status: 'confirmed' }, lines)
}

export async function notifyBuyer(deps: PurchaseDeps, ctx: Ctx, o: OrderRow, title: string, body?: string) {
  if (!o.buyer_user_id) return
  await ctx.notifications.notify([o.buyer_user_id], {
    kind: 'purchase.order-status',
    title: `${o.number}: ${title}`,
    ...(body ? { body } : {}),
    link: orderLink(o.id),
    resource: { type: ORDER_RESOURCE, id: o.id },
  })
}

// --- Sorgular ----------------------------------------------------------------------------------

const STATUS: Record<string, string> = translated({
  draft: 'Taslak',
  pending_approval: 'Onayda',
  confirmed: 'Onaylı',
  done: 'Tamamlandı',
  cancelled: 'İptal',
})
const LEVEL: Record<string, string> = translated({ none: 'Yok', partial: 'Kısmi', full: 'Tamamı' })

/** Durum olmayan liste görünümleri: iş kuyrukları */
const WORK_VIEWS: ReadonlySet<string> = new Set(['to_send', 'unacknowledged', 'to_receive', 'late'])

function workView(view: string, day: string): Array<TableFilter<OrderRow>> {
  const waiting = { status: 'confirmed' as const, receipt_status: { in: ['none', 'partial'] as const } }
  // Malı gelmeye başlayan siparişi tedarikçi almıştır; iletilmesi ya da teyidi aranmaz.
  const untouched = { status: 'confirmed' as const, receipt_status: 'none' as const, acknowledged_at: '' }
  if (view === 'to_send') return [{ ...untouched, sent_at: '' }]
  if (view === 'unacknowledged') return [{ ...untouched, sent_at: { from: '0' } }]
  if (view === 'to_receive') return [waiting]
  return [
    { ...waiting, promised_date: { from: '0', before: day } },
    { ...waiting, promised_date: '', expected_date: { from: '0', before: day } },
  ]
}

export function orderQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<PurchaseOrderFilter, PurchaseOrderDto[]> = {
    query: ListPurchaseOrders,
    access: O_READ,
    async handle(input, ctx) {
      const where = {
        ...(input?.supplierId ? { supplier_id: input.supplierId } : {}),
        ...(input?.status ? { status: input.status as OrderRow['status'] } : {}),
      }
      const [rows, names, scope] = await Promise.all([
        deps.t.orders.find(where, {
          orderBy: [
            ['order_date', 'desc'],
            ['number', 'desc'],
          ],
        }),
        supplierNames(deps),
        orderScope(ctx),
      ])
      return rows.filter(scope).map((o) => toOrder(o, names, today(ctx)))
    },
  }
  const page: QueryHandlerRegistration<{ status?: string } & { grid: PageRequest }, PageResult<PurchaseOrderDto>> = {
    query: PagePurchaseOrders,
    access: O_READ,
    async handle(input, ctx) {
      const found = await tablePage<OrderRow>(
        deps.t.orders,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(ORDER_RESOURCE) } }], open: [{ status: { in: ['draft', 'pending_approval', 'confirmed'] } }] },
          where: input.status && !WORK_VIEWS.has(input.status) ? { status: input.status as OrderRow['status'] } : {},
          anyOf: [await orderRule(ctx), ...(input.status && WORK_VIEWS.has(input.status) ? [workView(input.status, today(ctx))] : [])],
          orderBy: [
            ['order_date', 'desc'],
            ['number', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { number: 'number', ...supplierSearch(deps) }
      )
      const names = await supplierNames(deps, found.rows.map((o) => o.supplier_id))
      return { ...found, rows: found.rows.map((o) => toOrder(o, names, today(ctx))) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PurchaseOrderDetailDto> = {
    query: GetPurchaseOrder,
    access: O_READ,
    handle: (input, ctx) => orderDetail(deps, ctx, input.id),
  }
  const open: QueryHandlerRegistration<
    { variantId: string; warehouseId?: string },
    { variantId: string; qty: string; orderCount: number }
  > = {
    query: GetOpenPurchaseQty,
    access: O_READ,
    async handle(input) {
      const orders = new Map(
        (await deps.t.orders.find({ status: 'confirmed' }))
          .filter((o) => !input.warehouseId || o.warehouse_id === input.warehouseId)
          .map((o) => [o.id, o])
      )
      const lines = (await deps.t.orderLines.find({ variant_id: input.variantId })).filter((l) =>
        orders.has(l.order_id)
      )
      let total = qty('0')
      const counted = new Set<string>()
      for (const l of lines) {
        const left = qty(l.qty_ordered).subtract(qty(l.qty_received))
        if (left.isNegative() || left.isZero()) continue
        total = total.add(left)
        counted.add(l.order_id)
      }
      return { variantId: input.variantId, qty: qtyText(total), orderCount: counted.size }
    },
  }
  const exportOrders: QueryHandlerRegistration<
    PurchaseOrderFilter,
    { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
  > = {
    query: ExportPurchaseOrders,
    access: O_EXPORT,
    async handle(input, ctx) {
      const rows = await list.handle(input ?? {}, ctx)
      return {
        columns: [
          { key: 'number', label: __('Sipariş no') },
          { key: 'date', label: __('Tarih') },
          { key: 'supplier_code', label: __('Tedarikçi kodu') },
          { key: 'supplier', label: __('Tedarikçi') },
          { key: 'status', label: __('Durum') },
          { key: 'expected_date', label: __('Beklenen teslim') },
          { key: 'promised_date', label: __('Söz verilen teslim') },
          { key: 'supplier_ref', label: __('Tedarikçi referansı') },
          { key: 'currency', label: __('Para birimi') },
          { key: 'subtotal', label: __('Matrah') },
          { key: 'tax', label: __('KDV') },
          { key: 'total', label: __('Toplam') },
          { key: 'total_local', label: __('Toplam (yerel)') },
          { key: 'receipt', label: __('Kabul') },
          { key: 'bill', label: __('Fatura') },
        ],
        rows: rows.map((o) => ({
          number: o.number,
          date: o.orderDate,
          supplier_code: o.supplierCode,
          supplier: o.supplierName,
          status: STATUS[o.status] ?? o.status,
          expected_date: o.expectedDate,
          promised_date: o.promisedDate,
          supplier_ref: o.supplierRef,
          currency: o.currencyCode,
          subtotal: o.totals.subtotal,
          tax: o.totals.tax,
          total: o.totals.total,
          total_local: o.totals.totalLocal,
          receipt: LEVEL[o.receiptStatus] ?? o.receiptStatus,
          bill: LEVEL[o.billStatus] ?? o.billStatus,
        })),
      }
    },
  }
  return [list, page, get, open, exportOrders]
}

// --- Komutlar ----------------------------------------------------------------------------------

/** Taslak sipariş açar (talepten aktarma, RFQ kazananı ve sözleşmeden çekme de kullanır). */
export async function createOrder(
  deps: PurchaseDeps,
  ctx: Ctx,
  input: PurchaseOrderInput,
  links: { readonly agreementId?: string; readonly rfqId?: string } = {}
): Promise<string> {
  const { header } = await resolveHeader(deps, ctx, input)
  const built = await computeLines(deps, header, input.lines ?? [])
  const settings = await loadSettings(deps)
  const agreementId = links.agreementId ?? (await agreementOf(deps, header, built.lines))
  const id = ctx.newId()
  const now = ctx.now().toISOString()
  const row: OrderRow = {
    id,
    company_id: ctx.companyId!,
    number: draftNumber(id),
    status: 'draft',
    ...header,
    agreement_id: agreementId ?? null,
    rfq_id: links.rfqId ?? null,
    bill_policy: input.billPolicy ?? settings.default_bill_policy,
    ...totalsPatch(built.totals, header.currency_code, header.rate),
    receipt_status: 'none',
    bill_status: 'none',
    approval_request_id: null,
    approval_reason: '',
    cancel_reason: '',
    confirmed_at: '',
    sent_at: '',
    sent_to: '',
    acknowledged_at: '',
    promised_date: '',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.orders.insert(row)
  await writeLines(deps, ctx, row.id, built.lines)
  ctx.audit.resource(ORDER_RESOURCE, row.id)
  return row.id
}

/**
 * Taslak siparişte bir varyantın satır miktarını değiştirir (ikmal önerisi tekrarı, iş kuralı 10):
 * satırlar ve tutarlar baştan hesaplanır. Satır yoksa eklenir.
 */
export async function setDraftLineQty(
  deps: PurchaseDeps,
  ctx: Ctx,
  orderId: string,
  variantId: string,
  newQty: string
) {
  const o = await deps.t.orders.lockForUpdate({ id: orderId })
  if (!o || o.status !== 'draft') return false
  const current = await orderLines(deps, o.id)
  const inputs = current.map((l) => (l.variant_id === variantId ? { ...lineInput(l), qty: newQty } : lineInput(l)))
  if (!current.some((l) => l.variant_id === variantId)) inputs.push({ variantId, qty: newQty })
  const built = await computeLines(deps, o, inputs, o.id)
  await deps.t.orders.updateVersioned({ id: o.id }, o.version, {
    ...totalsPatch(built.totals, o.currency_code, o.rate),
    agreement_id: (await agreementOf(deps, o, built.lines)) ?? null,
    updated_at: ctx.now().toISOString(),
  })
  await writeLines(deps, ctx, o.id, built.lines)
  return true
}

/** Kaynağı ortadan kalkan taslağı iptal eder; onaya ya da tedarikçiye gitmediği için olayı ve stok adımı yoktur. */
export async function cancelDraft(deps: PurchaseDeps, ctx: Ctx, o: OrderRow, reason: string): Promise<void> {
  await deps.t.orders.updateVersioned({ id: o.id }, o.version, { status: 'cancelled', cancel_reason: reason, updated_at: ctx.now().toISOString() })
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'cancelled' }, reason: { after: reason } })
}

export function orderCommandHandlers(deps: PurchaseDeps, hooks: OrderHooks = {}) {
  const create: CommandHandlerRegistration<PurchaseOrderInput, PurchaseOrderDetailDto> = {
    command: CreatePurchaseOrder,
    access: O_CREATE,
    validate: (input) => readHeader(input, true),
    async handle(input, ctx) {
      const id = await createOrder(deps, ctx, input)
      return orderDetail(deps, ctx, id)
    },
  }

  const update: CommandHandlerRegistration<
    PurchaseOrderInput & { id: string; version: number },
    PurchaseOrderDetailDto
  > = {
    command: UpdatePurchaseOrder,
    access: O_UPDATE,
    validate(input) {
      const { id, version } = ref(input)
      return { ...readHeader(input, false), id, version }
    },
    async handle(input, ctx) {
      const before = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.edit, before.status, __('Yalnızca taslak sipariş düzenlenebilir.'))
      const { header } = await resolveHeader(deps, ctx, {
        ...input,
        buyerUserId: input.buyerUserId ?? before.buyer_user_id ?? undefined,
      } as PurchaseOrderInput)
      const current = await orderLines(deps, before.id)
      const built = await computeLines(deps, header, current.map(lineInput), before.id).catch((error: unknown) => {
        if (error instanceof ValidationError)
          throw new ValidationError(__('Satırlar yeni başlıkla hesaplanamadı; satırları düzeltin.'), error.issues)
        throw error
      })
      await deps.t.orders.updateVersioned({ id: before.id }, input.version, {
        ...header,
        agreement_id: (await agreementOf(deps, header, built.lines)) ?? null,
        bill_policy: input.billPolicy ?? before.bill_policy,
        ...totalsPatch(built.totals, header.currency_code, header.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, before.id, built.lines)
      ctx.audit.resource(ORDER_RESOURCE, before.id)
      return orderDetail(deps, ctx, before.id)
    },
  }

  const saveLines: CommandHandlerRegistration<
    { id: string; version: number; lines: readonly PurchaseOrderLineInput[] },
    PurchaseOrderDetailDto
  > = {
    command: SavePurchaseOrderLines,
    access: O_UPDATE,
    validate(input) {
      return ref(input, (r) => ({ lines: readLines(r, (input as { lines?: unknown } | null)?.lines) })) as {
        id: string
        version: number
        lines: readonly PurchaseOrderLineInput[]
      }
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.edit, o.status, __('Yalnızca taslak siparişin satırları değişebilir.'))
      const built = await computeLines(deps, o, input.lines, o.id)
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        ...totalsPatch(built.totals, o.currency_code, o.rate),
        agreement_id: (await agreementOf(deps, o, built.lines)) ?? null,
        updated_at: ctx.now().toISOString(),
      })
      const released = await writeLines(deps, ctx, o.id, built.lines)
      if (released.length) await hooks.released?.(deps, ctx, o, released)
      ctx.audit.resource(ORDER_RESOURCE, o.id, { lines: { after: built.lines.length } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const confirm: CommandHandlerRegistration<{ id: string; version: number }, PurchaseOrderDetailDto> = {
    command: ConfirmPurchaseOrder,
    access: O_CONFIRM,
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const draft = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.confirm, draft.status, __('Yalnızca taslak sipariş onaylanabilir.'))
      const lines = await orderLines(deps, draft.id)
      if (lines.length === 0) throw new ValidationError(__('Satırı olmayan sipariş onaylanamaz.'), [])
      await assertSupplierOpen(deps, draft)
      // Numara onayda verilir; reddedilip yeniden onaylanan belge numarasını korur.
      const number = await issueNumber(draft.number, () => ctx.sequences.next(ORDER_SEQUENCE.code))
      const o = { ...draft, number }
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { number, updated_at: ctx.now().toISOString() })
      // İş kuralı 2 ve 15.5: onay kuralı varsa onaya düşer (sistem işlemleri onaysız geçer).
      const opened = ctx.principal?.userId
        ? await deps.approvals.request({
            documentType: APPROVAL_ORDER,
            documentId: o.id,
            documentNo: o.number,
            title: sourceText('Satın alma siparişi {number}', { number: o.number }),
            amount: o.total_local,
            currency: LOCAL_CURRENCY,
            link: orderLink(o.id),
          })
        : undefined
      if (opened) {
        const reason = sourceText('Tutar onay kuralına takıldı.')
        await deps.t.orders.update(
          { id: o.id },
          {
            status: 'pending_approval',
            approval_request_id: opened.id,
            approval_reason: reason,
            updated_at: ctx.now().toISOString(),
          }
        )
        await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş onaya gönderildi ({no}). {reason}', { no: opened.no, reason }))
        ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'pending_approval' } })
      } else {
        await markConfirmed(deps, ctx, o.id, o.status, hooks)
      }
      return orderDetail(deps, ctx, o.id)
    },
  }

  const applyApproval: CommandHandlerRegistration<
    { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
    void
  > = {
    command: ApplyPurchaseOrderApproval,
    access: O_RECORD,
    async handle(input, ctx) {
      const o = await deps.t.orders.lockForUpdate({ id: input.documentId })
      if (!o || o.status !== 'pending_approval' || o.approval_request_id !== input.requestId) return
      await deps.t.orders.updateVersioned({ id: o.id }, o.version, { updated_at: ctx.now().toISOString() })
      if (input.decision !== 'granted') {
        const withdrawn = input.decision === 'withdrawn'
        await deps.t.orders.update(
          { id: o.id },
          { status: 'draft', approval_request_id: null, updated_at: ctx.now().toISOString() }
        )
        await ctx.activity.note(
          ORDER_RESOURCE,
          o.id,
          `${withdrawn ? sourceText('Onay talebi geri çekildi; sipariş taslağa döndü.') : sourceText('Onay reddedildi:')} ${input.reason ?? ''}`.trim()
        )
        ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'draft' } })
        if (!withdrawn) await notifyBuyer(deps, ctx, o, 'onay reddedildi', input.reason)
        return
      }
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Onay verildi.'))
      // Onay beklerken tedarikçi bloke olduysa sipariş taslağa döner.
      try {
        await assertSupplierOpen(deps, o)
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        await deps.t.orders.update({ id: o.id }, { status: 'draft', approval_request_id: null })
        await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('{message} Sipariş taslağa döndü.', { message: error.message }))
        await notifyBuyer(deps, ctx, o, sourceText('onaylanamadı'), error.message)
        return
      }
      await markConfirmed(deps, ctx, o.id, o.status, hooks)
      await notifyBuyer(deps, ctx, o, sourceText('onaylandı'))
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number; reason: string }, PurchaseOrderDetailDto> = {
    command: CancelPurchaseOrder,
    access: O_CANCEL,
    validate: (input) =>
      ref(input, (r) => ({ reason: r.text('reason', { required: true, max: 500 }) ?? '' })) as {
        id: string
        version: number
        reason: string
      },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.cancel, o.status, __('Bu durumdaki sipariş iptal edilemez.'))
      const lines = await orderLines(deps, o.id)
      const blocker = cancelBlocker(
        lines.map((l) => ({ qtyOrdered: l.qty_ordered, qtyReceived: l.qty_received, qtyBilled: l.qty_billed }))
      )
      if (blocker) throw new ValidationError(blocker, [])
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        status: 'cancelled',
        cancel_reason: input.reason,
        approval_request_id: null,
        updated_at: ctx.now().toISOString(),
      })
      if (o.status === 'pending_approval' && o.approval_request_id)
        await deps.approvals.cancel({
          requestId: o.approval_request_id,
          documentId: o.id,
          comment: __('Sipariş iptal edildi: {reason}', { reason: input.reason }),
        })
      if (o.status !== 'draft')
        ctx.publish(PurchaseOrderCancelledV1, { orderId: o.id, number: o.number, supplierId: o.supplier_id })
      ctx.audit.resource(ORDER_RESOURCE, o.id, {
        status: { before: o.status, after: 'cancelled' },
        reason: { after: input.reason },
      })
      await hooks.cancelled?.(deps, ctx, o)
      return orderDetail(deps, ctx, o.id)
    },
  }

  const close: CommandHandlerRegistration<{ id: string; version: number }, PurchaseOrderDetailDto> = {
    command: ClosePurchaseOrder,
    access: O_CLOSE,
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.close, o.status, __('Yalnızca onaylı sipariş kapatılabilir.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        status: 'done',
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'done' } })
      await hooks.closed?.(deps, ctx, o)
      return orderDetail(deps, ctx, o.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePurchaseOrder,
    access: O_DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.delete, o.status, __('Yalnızca taslak veya iptal edilmiş sipariş silinebilir.'))
      // Onaylanmış siparişin izi kalır: iptal edilse de numarası ve geçmişi silinmez.
      if (o.confirmed_at) throw new DomainError(__('Onaylanmış sipariş iptal edilse de silinemez.'))
      await hooks.deleted?.(deps, ctx, o)
      await deps.t.orderLines.delete({ order_id: o.id })
      await deps.t.orders.delete({ id: o.id })
      ctx.audit.resource(ORDER_RESOURCE, o.id, { number: { before: o.number } })
    },
  }

  return [create, update, saveLines, confirm, applyApproval, cancel, close, remove]
}
