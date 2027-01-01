/**
 * Satın alma talebi (Modül Kitapçığı 15.5 "Talep", 15.6 iş kuralı 2): taslak → gönderildi →
 * (onay) onaylandı · reddedildi → satırlar siparişe aktarıldıkça işlemde → tamamlandı · iptal.
 * Onay base onay motoruyla; kural yoksa gönderenin onay izni varsa doğrudan onaylanır, değilse
 * talep onaylayıcıyı bekler. Onaylı talebin satırları tedarikçiye göre taslak siparişlere aktarılır.
 */
import { AuthorizationError, DomainError, Money, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import {
  defineCommand,
  ID,
  InputReader,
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
  ApprovePurchaseRequisition,
  CancelPurchaseRequisition,
  ConvertPurchaseRequisition,
  CreatePurchaseRequisition,
  DeletePurchaseRequisition,
  GetPurchaseRequisition,
  ListPurchaseRequisitions,
  PurchaseRequisitionApprovedV1,
  RejectPurchaseRequisition,
  SubmitPurchaseRequisition,
  UpdatePurchaseRequisition,
  PagePurchaseRequisitions,
  type ConvertRequisitionInput,
  type ConvertRequisitionResult,
  type PurchaseRequisitionDetailDto,
  type PurchaseRequisitionDto,
  type PurchaseRequisitionFilter,
  type PurchaseRequisitionInput,
  type PurchaseRequisitionLineDto,
  type PurchaseRequisitionLineInput,
} from '../contracts/index.ts'
import { computePurchaseLine, normalizeQty, parsePercent, qty } from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, O_CREATE, O_RECORD, type PurchaseDeps } from './deps.ts'
import { PRICE, QTY } from './lines.ts'
import { dueDate, requestProgress } from '../domain/progress.ts'
import type { OrderHooks } from './orders.ts'
import { CONVERTIBLE, createPoolOrders, type PoolChoice } from './pool.ts'
import type { OrderLineRow, OrderRow, RequisitionLineRow, RequisitionRow } from './rows.ts'
import { supplierNames, variantNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type ScopeCtx = Pick<HandlerContext, 'principal' | 'can'>

export const REQUISITION_SEQUENCE = translated({
  code: 'purchase.requisition',
  pattern: 'ST-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satın alma talebi',
} as const)
export const REQUISITION_RESOURCE = 'purchase.requisition'
export const APPROVAL_REQUISITION = 'purchase.requisition'
export const requisitionLink = (id: string) => `/purchase/requisitions/${id}`

const p = (permission: string) => ({ permission }) as const
const RQ_READ = p('purchase.requisition.read')
const RQ_CREATE = p('purchase.requisition.create')
const RQ_UPDATE = p('purchase.requisition.update')
const RQ_SUBMIT = p('purchase.requisition.submit')
const RQ_APPROVE = p('purchase.requisition.approve')
const RQ_READ_ALL = 'purchase.requisition.read-all'

const SOURCES = ['manual', 'reorder', 'api'] as const
const STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'in_progress', 'done', 'cancelled'] as const
const EDITABLE = ['draft', 'rejected']
const dot = (v: string) => v.replace(',', '.')

/** İç komut: base onay olayı sonucunu talebe işler (yalnızca olay tüketicisi çağırır). */
export const ApplyPurchaseRequisitionApproval = defineCommand<
  { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
  void
>('purchase.apply-requisition-approval.v1')

// --- Kayıt kuralı "kendi talepleri" (15.9) -----------------------------------------------------

async function requisitionRule(ctx: ScopeCtx): Promise<Array<TableFilter<RequisitionRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(RQ_READ_ALL))) return [{}]
  return [{ requested_by: ctx.principal?.userId ?? null }]
}
async function requisitionScope(ctx: ScopeCtx): Promise<(row: RequisitionRow) => boolean> {
  const rule = await requisitionRule(ctx)
  return (row) => matchesAny<RequisitionRow>(rule, row)
}

/** `ctx` null ise kayıt kuralı uygulanmaz (onaylayıcı ve siparişe aktaran alıcı). */
async function loadRequisition(
  deps: PurchaseDeps,
  ctx: ScopeCtx | null,
  id: string,
  lock = false
): Promise<RequisitionRow> {
  const row = lock ? await deps.t.requisitions.lockForUpdate({ id }) : await deps.t.requisitions.findOne({ id })
  if (!row) throw new NotFoundError(__('Satın alma talebi bulunamadı.'))
  if (ctx && !(await requisitionScope(ctx))(row))
    throw new AuthorizationError(__('Bu talep başka bir kullanıcıya ait; görme yetkiniz yok.'))
  return row
}

const requisitionLines = (deps: PurchaseDeps, id: string) =>
  deps.t.requisitionLines.find({ requisition_id: id }, { orderBy: [['sequence', 'asc']] })

// --- Dönüşümler --------------------------------------------------------------------------------

type Names = ReadonlyMap<string, { code: string; name: string }>

function toRequisition(
  r: RequisitionRow,
  users: ReadonlyMap<string, string>,
  lines: readonly RequisitionLineRow[]
): PurchaseRequisitionDto {
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    source: r.source,
    originRef: r.origin_ref,
    requestedBy: r.requested_by,
    requestedByName: r.requested_by ? (users.get(r.requested_by) ?? '') : '',
    department: r.department,
    costCenterId: r.cost_center_id,
    warehouseId: r.warehouse_id,
    neededBy: r.needed_by,
    reason: r.reason,
    estimatedTotal: r.estimated_total,
    approvalRequestId: r.approval_request_id,
    decisionNote: r.decision_note,
    submittedAt: r.submitted_at,
    approvedAt: r.approved_at,
    lineCount: lines.length,
    orderedLineCount: lines.filter((l) => l.order_line_id).length,
    version: r.version,
    createdAt: r.created_at,
  }
}

function toLine(
  l: RequisitionLineRow,
  variants: Names,
  suppliers: Names,
  orders: ReadonlyMap<string, { readonly order: OrderRow; readonly lines: ReadonlyMap<string, OrderLineRow> }>
): PurchaseRequisitionLineDto {
  const found = l.order_id ? orders.get(l.order_id) : undefined
  const ol = l.order_line_id ? found?.lines.get(l.order_line_id) : undefined
  return {
    id: l.id,
    sequence: l.sequence,
    variantId: l.variant_id,
    variantCode: l.variant_id ? (variants.get(l.variant_id)?.code ?? '') : '',
    description: l.description,
    qty: l.qty,
    uomCode: l.uom_code,
    estimatedPrice: l.estimated_price,
    suggestedSupplierId: l.suggested_supplier_id,
    suggestedSupplierName: l.suggested_supplier_id ? (suppliers.get(l.suggested_supplier_id)?.name ?? '') : '',
    neededBy: l.needed_by,
    orderId: l.order_id,
    orderNo: found?.order.number ?? '',
    orderLineId: l.order_line_id,
    progress: requestProgress({
      inRfq: !!l.rfq_line_id,
      order: found && { status: found.order.status, qtyOrdered: ol?.qty_ordered ?? l.qty, qtyReceived: ol?.qty_received ?? '0' },
    }),
    dueDate: found && (found.order.status === 'confirmed' || found.order.status === 'done') ? dueDate(found.order) : '',
  }
}

const userNames = async (deps: PurchaseDeps) => new Map((await deps.refs.users()).map((u) => [u.id, u.name]))

async function detail(deps: PurchaseDeps, ctx: ScopeCtx | null, id: string): Promise<PurchaseRequisitionDetailDto> {
  const r = await loadRequisition(deps, ctx, id)
  const [lines, users, variants, suppliers] = await Promise.all([
    requisitionLines(deps, id),
    userNames(deps),
    variantNames(deps),
    supplierNames(deps),
  ])
  const orderIds = [...new Set(lines.map((l) => l.order_id).filter((x): x is string => !!x))]
  const orders = new Map<string, { order: OrderRow; lines: Map<string, OrderLineRow> }>()
  for (const oid of orderIds) {
    const order = await deps.t.orders.findOne({ id: oid })
    if (order) orders.set(order.id, { order, lines: new Map((await deps.t.orderLines.find({ order_id: oid })).map((l) => [l.id, l])) })
  }
  return { ...toRequisition(r, users, lines), lines: lines.map((l) => toLine(l, variants, suppliers, orders)) }
}

// --- Girdi -------------------------------------------------------------------------------------

function readInput(input: unknown, withRef: boolean): PurchaseRequisitionInput & { id?: string; version?: number } {
  const r = new InputReader(input)
  const out: Record<string, unknown> = {}
  const put = (k: string, v: unknown) => {
    if (v !== undefined && v !== '') out[k] = v
  }
  if (withRef) {
    out.id = r.text('id', { required: true, pattern: ID }) ?? ''
    out.version = r.int('version', { required: true, min: 1 }) ?? 0
  }
  const source = r.text('source')
  if (source && !(SOURCES as readonly string[]).includes(source))
    r.issues.push({ path: 'source', message: __('manual, reorder veya api') })
  else put('source', source)
  put('originRef', r.text('originRef', { max: 120 }))
  put('department', r.text('department', { max: 80 }))
  put('costCenterId', r.text('costCenterId', { max: 40 }))
  put('warehouseId', r.text('warehouseId', { pattern: ID }))
  put('neededBy', r.text('neededBy', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }))
  put('reason', r.text('reason', { max: 1000 }))
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: PurchaseRequisitionLineInput[] = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
  else
    for (const [i, item] of raw.entries()) {
      const l = new InputReader(item)
      const line: Record<string, unknown> = {}
      const lp = (k: string, v: unknown) => {
        if (v !== undefined && v !== '') line[k] = v
      }
      lp('variantId', l.text('variantId', { pattern: ID }))
      lp('description', l.text('description', { max: 300 }))
      line.qty =
        l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
      lp('uomCode', l.text('uomCode', { max: 10 }))
      lp('estimatedPrice', l.text('estimatedPrice', { pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') }))
      lp('suggestedSupplierId', l.text('suggestedSupplierId', { pattern: ID }))
      lp('neededBy', l.text('neededBy', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }))
      r.absorb(`lines.${i}`, l)
      lines.push(line as unknown as PurchaseRequisitionLineInput)
    }
  out.lines = lines
  r.done()
  return out as unknown as PurchaseRequisitionInput & { id?: string; version?: number }
}

const ref = (input: unknown, note?: 'optional' | 'required') => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  const text = note ? r.text('note', { required: note === 'required', max: 500 }) : undefined
  r.done()
  return { id, version, ...(text ? { note: text } : {}) }
}

type BuiltLine = Omit<RequisitionLineRow, 'id' | 'company_id' | 'requisition_id'>

/** Satırları doğrular; katalogdaki ürünün satın alma birimi ve adı varsayılan olur. */
async function buildLines(deps: PurchaseDeps, inputs: readonly PurchaseRequisitionLineInput[]) {
  const issues: InputIssue[] = []
  const out: BuiltLine[] = []
  const variants = new Map((await deps.products.variants()).map((v) => [v.id, v]))
  const units = new Set((await deps.products.units()).map((u) => u.code))
  const suppliers = new Set((await deps.partners.suppliers()).map((s) => s.id))
  const zero = parsePercent('0')!
  let total = Money.zero(LOCAL_CURRENCY)
  for (const [i, l] of inputs.entries()) {
    const at = (field: string, message: string) => issues.push({ path: `lines.${i}.${field}`, message })
    const q = dot(l.qty)
    if (qty(q).isZero()) at('qty', __('sıfırdan büyük olmalı'))
    let description = l.description ?? ''
    let uom = l.uomCode ?? ''
    if (l.variantId) {
      const v = variants.get(l.variantId)
      if (!v) {
        at('variantId', __('ürün bulunamadı'))
        continue
      }
      const purchasable = await deps.products.purchasable(v.id)
      if (!purchasable.purchasable) at('variantId', purchasable.reason || __('ürün satın almaya kapalı'))
      description ||= v.name
      uom ||= purchasable.purchaseUomCode
    } else {
      if (!description) at('description', __('katalog dışı satırda açıklama zorunlu'))
      uom ||= 'C62'
    }
    if (!units.has(uom)) at('uomCode', __('birim bulunamadı'))
    if (l.suggestedSupplierId && !suppliers.has(l.suggestedSupplierId))
      at('suggestedSupplierId', __('tedarikçi bulunamadı'))
    const price = l.estimatedPrice ? dot(l.estimatedPrice) : ''
    if (price && !qty(q).isZero())
      total = total.add(
        computePurchaseLine({
          qty: q,
          unitPrice: price,
          currency: LOCAL_CURRENCY,
          discount: zero,
          taxRate: zero,
          withholding: zero,
        }).net
      )
    out.push({
      sequence: (i + 1) * 10,
      variant_id: l.variantId ?? null,
      description,
      qty: normalizeQty(q),
      uom_code: uom,
      estimated_price: price,
      suggested_supplier_id: l.suggestedSupplierId ?? null,
      needed_by: l.neededBy ?? '',
      rfq_line_id: null,
      order_id: null,
      order_line_id: null,
    })
  }
  if (!inputs.length) issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return { lines: out, total: total.toDecimalString() }
}

async function writeLines(deps: PurchaseDeps, ctx: Ctx, id: string, lines: readonly BuiltLine[]) {
  await deps.t.requisitionLines.delete({ requisition_id: id })
  for (const l of lines)
    await deps.t.requisitionLines.insert({ ...l, id: ctx.newId(), company_id: ctx.companyId!, requisition_id: id })
}

const header = (input: PurchaseRequisitionInput) => ({
  department: input.department ?? '',
  cost_center_id: input.costCenterId ?? null,
  warehouse_id: input.warehouseId ?? null,
  needed_by: input.neededBy ?? '',
  reason: input.reason ?? '',
})

// --- Durum geçişleri ---------------------------------------------------------------------------

export async function notifyRequester(ctx: Ctx, r: RequisitionRow, title: string, body?: string) {
  if (!r.requested_by || r.requested_by === ctx.principal?.userId) return
  await ctx.notifications.notify([r.requested_by], {
    kind: 'purchase.requisition-status',
    title: `${r.number}: ${title}`,
    ...(body ? { body } : {}),
    link: requisitionLink(r.id),
    resource: { type: REQUISITION_RESOURCE, id: r.id },
  })
}

async function markApproved(deps: PurchaseDeps, ctx: HandlerContext, r: RequisitionRow, note: string) {
  const now = ctx.now().toISOString()
  await deps.t.requisitions.update(
    { id: r.id },
    {
      status: 'approved',
      approved_at: now,
      decision_note: note,
      approval_request_id: r.approval_request_id,
      updated_at: now,
    }
  )
  const lines = await requisitionLines(deps, r.id)
  ctx.publish(PurchaseRequisitionApprovedV1, {
    requisitionId: r.id,
    number: r.number,
    requestedBy: r.requested_by,
    source: r.source,
    originRef: r.origin_ref,
    lines: lines.map((l) => ({
      lineId: l.id,
      variantId: l.variant_id,
      description: l.description,
      qty: l.qty,
      uomCode: l.uom_code,
    })),
  })
  ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'approved' } })
  await ctx.activity.note(REQUISITION_RESOURCE, r.id, note ? sourceText('Talep onaylandı: {note}', { note }) : sourceText('Talep onaylandı.'))
  await notifyRequester(ctx, r, sourceText('talep onaylandı'), note || undefined)
}

async function markRejected(deps: PurchaseDeps, ctx: Ctx, r: RequisitionRow, note: string) {
  await deps.t.requisitions.update(
    { id: r.id },
    { status: 'rejected', decision_note: note, approval_request_id: null, updated_at: ctx.now().toISOString() }
  )
  ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'rejected' } })
  await ctx.activity.note(REQUISITION_RESOURCE, r.id, sourceText('Talep reddedildi: {note}', { note }).trim())
  await notifyRequester(ctx, r, 'talep reddedildi', note || undefined)
}

/** Satırların sipariş bağlantısına göre onaylı · işlemde · tamamlandı durumunu yeniden yazar. */
export async function refreshProgress(deps: PurchaseDeps, ctx: Ctx, id: string) {
  const r = await deps.t.requisitions.findOne({ id })
  if (!r || (!CONVERTIBLE.includes(r.status) && r.status !== 'done')) return
  const lines = await requisitionLines(deps, id)
  const ordered = lines.filter((l) => l.order_line_id).length
  const status = ordered === 0 ? 'approved' : ordered === lines.length ? 'done' : 'in_progress'
  if (status !== r.status) {
    await deps.t.requisitions.update({ id }, { status, updated_at: ctx.now().toISOString() })
    ctx.audit.resource(REQUISITION_RESOURCE, id, { status: { before: r.status, after: status } })
  }
}

/** İptal veya silinen siparişin talep satırları serbest kalır (yeniden aktarılabilir). */
export function requisitionHooks(): OrderHooks {
  const release: NonNullable<OrderHooks['cancelled']> = async (deps, ctx, o) => {
    const lines = await deps.t.requisitionLines.find({ order_id: o.id })
    if (!lines.length) return
    for (const l of lines) await deps.t.requisitionLines.update({ id: l.id }, { order_id: null, order_line_id: null, rfq_line_id: null })
    for (const rid of new Set(lines.map((l) => l.requisition_id))) {
      await refreshProgress(deps, ctx, rid)
      await ctx.activity.note(
        REQUISITION_RESOURCE,
        rid,
        sourceText('{number} siparişi iptal edildi veya silindi; satırlar yeniden aktarılabilir.', { number: o.number })
      )
    }
  }
  return {
    cancelled: release,
    deleted: release,
    async released(deps, ctx, o, requisitionIds) {
      for (const rid of requisitionIds) {
        await refreshProgress(deps, ctx, rid)
        await ctx.activity.note(REQUISITION_RESOURCE, rid, sourceText('Talep satırı {number} siparişinden çıkarıldı; yeniden aktarılabilir.', { number: o.number }))
      }
    },
  }
}

/** "Satın alınacaklar" listesinden açılan siparişlerin taleplere işlenmesi */
export async function afterPoolOrders(deps: PurchaseDeps, ctx: Ctx, requisitionIds: readonly string[], orders: ReadonlyArray<{ number: string }>) {
  for (const id of requisitionIds) {
    await refreshProgress(deps, ctx, id)
    await ctx.activity.note(REQUISITION_RESOURCE, id, sourceText('Siparişe aktarıldı: {number}.', { number: orders.map((o) => o.number).join(', ') }))
  }
}

/** Malı gelen talep satırlarını talep edene bildirir; `arrived`: kabul edilen miktarı artan sipariş satırları. */
export async function notifyArrivals(deps: PurchaseDeps, ctx: Ctx, arrived: readonly OrderLineRow[]) {
  if (!arrived.length) return
  const lines = new Map(arrived.map((l) => [l.id, l]))
  const waiting = await deps.t.requisitionLines.select({ where: { order_line_id: { in: [...lines.keys()] } } })
  for (const [id, rows] of Map.groupBy(waiting, (l) => l.requisition_id)) {
    const r = await deps.t.requisitions.findOne({ id })
    if (!r) continue
    const whole = rows.every((l) => qty(lines.get(l.order_line_id!)!.qty_received).compare(qty(lines.get(l.order_line_id!)!.qty_ordered)) >= 0)
    await notifyRequester(ctx, r, whole ? sourceText('istediğiniz mal geldi') : sourceText('istediğiniz malın bir kısmı geldi'), rows.map((l) => l.description).join(', '))
  }
}

// --- Sorgular ----------------------------------------------------------------------------------

export function requisitionQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<PurchaseRequisitionFilter, PurchaseRequisitionDto[]> = {
    query: ListPurchaseRequisitions,
    access: RQ_READ,
    async handle(input, ctx) {
      const status = input?.status && (STATUSES as readonly string[]).includes(input.status) ? input.status : undefined
      const [rows, users, scope] = await Promise.all([
        deps.t.requisitions.find(status ? { status } : {}, { orderBy: [['created_at', 'desc']] }),
        userNames(deps),
        requisitionScope(ctx),
      ])
      const lines = await deps.t.requisitionLines.find({})
      return rows
        .filter(scope)
        .filter((r) => !input?.toOrder || CONVERTIBLE.includes(r.status))
        .filter((r) => !input?.awaitingDecision || (r.status === 'submitted' && !r.approval_request_id))
        .map((r) =>
          toRequisition(
            r,
            users,
            lines.filter((l) => l.requisition_id === r.id)
          )
        )
    },
  }
  const page: QueryHandlerRegistration<PurchaseRequisitionFilter & { grid: PageRequest }, PageResult<PurchaseRequisitionDto>> = {
    query: PagePurchaseRequisitions,
    access: RQ_READ,
    async handle(input, ctx) {
      const status = input.status && (STATUSES as readonly string[]).includes(input.status) ? input.status : undefined
      const users = await userNames(deps)
      const found = await tablePage<RequisitionRow>(
        deps.t.requisitions,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(REQUISITION_RESOURCE) } }], open: [{ status: { in: ['draft', 'submitted', 'approved', 'in_progress'] } }] },
          where: status ? { status } : {},
          anyOf: [
            await requisitionRule(ctx),
            ...(input.toOrder ? [[{ status: { in: CONVERTIBLE } }]] : []),
            ...(input.awaitingDecision ? [[{ status: 'submitted' as const, approval_request_id: null }]] : []),
          ],
          orderBy: [['created_at', 'desc']],
        },
        readPageRequest(new InputReader(input)),
        {
          number: 'number',
          department: 'department',
          requester: ({ term }) => {
            const wanted = term.toLocaleLowerCase('tr')
            const matching = [...users].filter(([, name]) => name.toLocaleLowerCase('tr').startsWith(wanted))
            return [{ requested_by: { in: matching.map(([id]) => id) } }]
          },
        }
      )
      const lines = await deps.t.requisitionLines.select({ where: { requisition_id: { in: found.rows.map((r) => r.id) } } })
      return { ...found, rows: found.rows.map((r) => toRequisition(r, users, lines.filter((l) => l.requisition_id === r.id))) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PurchaseRequisitionDetailDto> = {
    query: GetPurchaseRequisition,
    access: RQ_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    handle: (input, ctx) => detail(deps, ctx, input.id),
  }
  return [list, page, get]
}

// --- Komutlar ----------------------------------------------------------------------------------

/** Taslak talep açar (elle veya ikmal önerisinden); talep numarasını değil kimliğini döner. */
export async function createRequisition(
  deps: PurchaseDeps,
  ctx: Ctx,
  input: PurchaseRequisitionInput
): Promise<string> {
  const built = await buildLines(deps, input.lines)
  const now = ctx.now().toISOString()
  const row: RequisitionRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(REQUISITION_SEQUENCE.code),
    status: 'draft',
    source: input.source ?? 'manual',
    origin_ref: input.originRef ?? '',
    requested_by: ctx.principal?.userId ?? null,
    ...header(input),
    estimated_total: built.total,
    approval_request_id: null,
    decision_note: '',
    submitted_at: '',
    approved_at: '',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.requisitions.insert(row)
  await writeLines(deps, ctx, row.id, built.lines)
  ctx.audit.resource(REQUISITION_RESOURCE, row.id)
  return row.id
}

export function requisitionCommandHandlers(deps: PurchaseDeps) {
  const create: CommandHandlerRegistration<PurchaseRequisitionInput, PurchaseRequisitionDetailDto> = {
    command: CreatePurchaseRequisition,
    access: RQ_CREATE,
    validate: (input) => readInput(input, false),
    async handle(input, ctx) {
      return detail(deps, ctx, await createRequisition(deps, ctx, input))
    },
  }

  const update: CommandHandlerRegistration<
    PurchaseRequisitionInput & { id: string; version: number },
    PurchaseRequisitionDetailDto
  > = {
    command: UpdatePurchaseRequisition,
    access: RQ_UPDATE,
    validate: (input) => readInput(input, true) as PurchaseRequisitionInput & { id: string; version: number },
    async handle(input, ctx) {
      const r = await loadRequisition(deps, ctx, input.id, true)
      if (!EDITABLE.includes(r.status)) throw new DomainError(__('Yalnızca taslak veya reddedilmiş talep düzenlenebilir.'))
      const built = await buildLines(deps, input.lines)
      await deps.t.requisitions.updateVersioned({ id: r.id }, input.version, {
        ...header(input),
        status: 'draft',
        estimated_total: built.total,
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, r.id, built.lines)
      ctx.audit.resource(
        REQUISITION_RESOURCE,
        r.id,
        r.status === 'draft' ? {} : { status: { before: r.status, after: 'draft' } }
      )
      return detail(deps, ctx, r.id)
    },
  }

  const submit: CommandHandlerRegistration<{ id: string; version: number }, PurchaseRequisitionDetailDto> = {
    command: SubmitPurchaseRequisition,
    access: RQ_SUBMIT,
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const r = await loadRequisition(deps, ctx, input.id, true)
      if (!EDITABLE.includes(r.status))
        throw new DomainError(__('Yalnızca taslak veya reddedilmiş talep onaya gönderilebilir.'))
      if ((await deps.t.requisitionLines.count({ requisition_id: r.id })) === 0)
        throw new ValidationError(__('Satırı olmayan talep gönderilemez.'), [])
      const now = ctx.now().toISOString()
      await deps.t.requisitions.updateVersioned({ id: r.id }, input.version, {
        status: 'submitted',
        submitted_at: now,
        decision_note: '',
        updated_at: now,
      })
      // İş kuralı 2: onay kuralı varsa base onay motoruna düşer (sistem işlemleri onaysız geçer).
      const opened = ctx.principal?.userId
        ? await deps.approvals.request({
            documentType: APPROVAL_REQUISITION,
            documentId: r.id,
            documentNo: r.number,
            title: sourceText('Satın alma talebi {number}', { number: r.number }),
            amount: r.estimated_total,
            currency: LOCAL_CURRENCY,
            link: requisitionLink(r.id),
          })
        : undefined
      const submitted = { ...r, status: 'submitted' as const }
      if (opened) {
        await deps.t.requisitions.update({ id: r.id }, { approval_request_id: opened.id })
        await ctx.activity.note(REQUISITION_RESOURCE, r.id, sourceText('Talep onaya gönderildi ({no}).', { no: opened.no }))
        ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'submitted' } })
      } else if (ctx.principal?.kind === 'system' || (await ctx.can(RQ_APPROVE.permission))) {
        await markApproved(deps, ctx, submitted, '')
      } else {
        await ctx.activity.note(REQUISITION_RESOURCE, r.id, sourceText('Talep gönderildi; onaylayıcıyı bekliyor.'))
        ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'submitted' } })
      }
      return detail(deps, ctx, r.id)
    },
  }

  const decide = (
    decision: 'approve' | 'reject'
  ): CommandHandlerRegistration<{ id: string; version: number; note?: string }, PurchaseRequisitionDetailDto> => ({
    command: (decision === 'approve' ? ApprovePurchaseRequisition : RejectPurchaseRequisition) as never,
    access: RQ_APPROVE,
    validate: (input) => ref(input, decision === 'approve' ? 'optional' : 'required'),
    async handle(input, ctx) {
      const r = await loadRequisition(deps, null, input.id, true)
      if (r.status !== 'submitted') throw new DomainError(__('Yalnızca gönderilmiş talep onaylanır veya reddedilir.'))
      if (r.approval_request_id)
        throw new DomainError(__('Bu talep onay kuralına takıldı; kararı onay talebi üzerinden verin.'))
      if (r.requested_by && r.requested_by === ctx.principal?.userId)
        throw new DomainError(__('Kendi talebinizi onaylayamaz veya reddedemezsiniz; başka bir onaylayıcı karar vermeli.'))
      await deps.t.requisitions.updateVersioned({ id: r.id }, input.version, { updated_at: ctx.now().toISOString() })
      if (decision === 'approve') await markApproved(deps, ctx, r, input.note ?? '')
      else await markRejected(deps, ctx, r, input.note ?? '')
      return detail(deps, null, r.id)
    },
  })

  const applyApproval: CommandHandlerRegistration<
    { requestId: string; documentId: string; decision: 'granted' | 'rejected' | 'withdrawn'; reason?: string },
    void
  > = {
    command: ApplyPurchaseRequisitionApproval,
    access: O_RECORD,
    async handle(input, ctx) {
      const r = await deps.t.requisitions.lockForUpdate({ id: input.documentId })
      if (!r || r.status !== 'submitted' || r.approval_request_id !== input.requestId) return
      await deps.t.requisitions.updateVersioned({ id: r.id }, r.version, { updated_at: ctx.now().toISOString() })
      if (input.decision === 'granted') await markApproved(deps, ctx, r, '')
      else if (input.decision === 'withdrawn') {
        await deps.t.requisitions.update(
          { id: r.id },
          { status: 'draft', approval_request_id: null, updated_at: ctx.now().toISOString() }
        )
        ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'draft' } })
        await ctx.activity.note(
          REQUISITION_RESOURCE,
          r.id,
          sourceText('Onay talebi geri çekildi; talep taslağa döndü. {reason}', { reason: input.reason ?? '' }).trim()
        )
      } else await markRejected(deps, ctx, r, input.reason ?? '')
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number }, PurchaseRequisitionDetailDto> = {
    command: CancelPurchaseRequisition,
    access: RQ_UPDATE,
    validate: (input) => ref(input),
    async handle(input, ctx) {
      const r = await loadRequisition(deps, ctx, input.id, true)
      if (!['draft', 'submitted', 'approved', 'rejected'].includes(r.status))
        throw new DomainError(__('Siparişe aktarılmış veya kapanmış talep iptal edilemez.'))
      await deps.t.requisitions.updateVersioned({ id: r.id }, input.version, {
        status: 'cancelled',
        approval_request_id: null,
        updated_at: ctx.now().toISOString(),
      })
      if (r.status === 'submitted' && r.approval_request_id)
        await deps.approvals.cancel({
          requestId: r.approval_request_id,
          documentId: r.id,
          comment: __('Talep iptal edildi.'),
        })
      ctx.audit.resource(REQUISITION_RESOURCE, r.id, { status: { before: r.status, after: 'cancelled' } })
      return detail(deps, ctx, r.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePurchaseRequisition,
    access: RQ_UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const r = await loadRequisition(deps, ctx, input.id, true)
      if (r.status !== 'draft' && r.status !== 'cancelled')
        throw new DomainError(__('Yalnızca taslak veya iptal edilmiş talep silinebilir.'))
      await deps.t.requisitionLines.delete({ requisition_id: r.id })
      await deps.t.requisitions.delete({ id: r.id })
      ctx.audit.resource(REQUISITION_RESOURCE, r.id, { number: { before: r.number } })
    },
  }

  const convert: CommandHandlerRegistration<ConvertRequisitionInput, ConvertRequisitionResult> = {
    command: ConvertPurchaseRequisition,
    access: O_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const raw = (input as { lines?: unknown } | null)?.lines
      let lines: Array<{ lineId: string; supplierId?: string; variantId?: string }> | undefined
      if (raw !== undefined) {
        lines = []
        if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
        else
          for (const [i, item] of raw.entries()) {
            const l = new InputReader(item)
            const lineId = l.text('lineId', { required: true, pattern: ID }) ?? ''
            const supplierId = l.text('supplierId', { pattern: ID })
            const variantId = l.text('variantId', { pattern: ID })
            r.absorb(`lines.${i}`, l)
            lines.push({ lineId, ...(supplierId ? { supplierId } : {}), ...(variantId ? { variantId } : {}) })
          }
      }
      r.done()
      return { id, version, ...(lines ? { lines } : {}) }
    },
    async handle(input, ctx) {
      // Talebi aktaran alıcı talep sahibi olmayabilir: kayıt kuralı yerine sipariş açma izni yeter.
      const r = await loadRequisition(deps, null, input.id, true)
      if (!CONVERTIBLE.includes(r.status)) throw new DomainError(__('Yalnızca onaylı talep siparişe aktarılır.'))
      await deps.t.requisitions.updateVersioned({ id: r.id }, input.version, { updated_at: ctx.now().toISOString() })
      const lines = (await requisitionLines(deps, r.id)).filter((l) => !l.order_line_id)
      type Choice = { readonly lineId: string; readonly supplierId?: string; readonly variantId?: string }
      const chosen: Array<{ choice: Choice; line: RequisitionLineRow | undefined }> = input.lines
        ? input.lines.map((c) => ({ choice: c, line: lines.find((l) => l.id === c.lineId) }))
        : lines
            .filter((l) => l.suggested_supplier_id && l.variant_id)
            .map((line) => ({ choice: { lineId: line.id }, line }))
      const issues: InputIssue[] = []
      const choices: PoolChoice[] = []
      for (const [i, { choice, line }] of chosen.entries()) {
        if (!line) {
          issues.push({ path: `lines.${i}.lineId`, message: __('açık talep satırı bulunamadı (aktarılmış olabilir)') })
          continue
        }
        const supplierId = choice.supplierId ?? line.suggested_supplier_id
        const variantId = line.variant_id ?? choice.variantId
        if (!supplierId)
          issues.push({ path: `lines.${i}.supplierId`, message: __('satır {sequence}: tedarikçi seçin', { sequence: line.sequence }) })
        if (!variantId)
          issues.push({
            path: `lines.${i}.variantId`,
            message: __('satır {sequence}: katalog dışı satır için ürün seçin', { sequence: line.sequence }),
          })
        if (!supplierId || !variantId) continue
        choices.push({ requisition: r, line, supplierId, variantId })
      }
      if (!choices.length && !issues.length) issues.push({ path: 'lines', message: __('aktarılacak satır yok') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const created = await createPoolOrders(deps, ctx, choices)
      await refreshProgress(deps, ctx, r.id)
      await ctx.activity.note(
        REQUISITION_RESOURCE,
        r.id,
        sourceText('Siparişe aktarıldı: {number}.', { number: created.map((o) => o.number).join(', ') })
      )
      return { orders: created, requisition: await detail(deps, null, r.id) }
    },
  }

  return [create, update, submit, decide('approve'), decide('reject'), applyApproval, cancel, remove, convert]
}
