/**
 * Satış siparişi (Modül Kitapçığı sales, "Durum makinesi · Sipariş"), birinci dilim: taslak →
 * onaylı → tamamlandı / iptal. Kredi kontrolü, bloke ve onay akışı ile sevk/fatura takibi
 * ikinci dilimdedir; stock kurulu değilken onaylı sipariş sevk adımı olmadan çalışır (kabul 7).
 */
import { DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import {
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
  type TableFilter,
} from '@atlas/sdk'
import {
  CancelSalesOrder,
  CloseSalesOrder,
  ConfirmSalesOrder,
  CreateSalesOrder,
  DeleteSalesOrder,
  ExportSalesOrders,
  GetOpenOrderExposure,
  GetSalesOrder,
  ListOpenOrdersByCustomer,
  ListSalesOrders,
  OrderCancelledV1,
  OrderDoneV1,
  SaveSalesOrderLines,
  UpdateSalesOrder,
  PageSalesOrders,
  type ListFilter,
  type SalesLineInput,
  type SalesOrderDetailDto,
  type SalesOrderDto,
  type SalesOrderExportDto,
  type SalesOrderInput,
  type SalesOrderListDto,
} from '../contracts/index.ts'
import { effectiveInvoicePolicy } from '../domain/fulfilment.ts'
import { dueDate as dueDateOf, isLateOrder } from '../domain/progress.ts'
import { ORDER_ACTIONS } from '../domain/sales.ts'
import { cancelBlockers, confirmOrder, openOrderExposure, toMoveDto } from './fulfilment.ts'
import {
  DATE,
  assertStatus,
  assertVisible,
  customerNames,
  documentScope,
  readHeader,
  resolveHeader,
  today,
  toOrderLineDto,
  toTotals,
  totalsPatch,
  variantCodes,
  documentRule,
  customerSearch,
} from './documents.ts'
import {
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
  O_UPDATE,
  type SalesDeps,
} from './deps.ts'
import { assertNoOpenInvoice } from './invoicing.ts'
import { buildLines, readLines, type BuiltLine } from './lines.ts'
import { lineInput } from './quotations.ts'
import type { OrderRow } from './rows.ts'
import { customerTermsRow, loadSettings } from './setup.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Names = ReadonlyMap<string, { code: string; name: string }>

export function toOrder(o: OrderRow, names: Names, day: string): SalesOrderDto {
  const c = names.get(o.customer_id)
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    quotationId: o.quotation_id,
    customerId: o.customer_id,
    customerCode: c?.code ?? '',
    customerName: c?.name ?? '',
    contactPersonId: o.contact_person_id,
    invoiceAddressId: o.invoice_address_id,
    deliveryAddressId: o.delivery_address_id,
    documentDate: o.document_date,
    currencyCode: o.currency_code,
    rate: o.rate,
    pricelistId: o.pricelist_id,
    paymentTermId: o.payment_term_id,
    incoterm: o.incoterm,
    salesRepUserId: o.sales_rep_user_id,
    customerPoNo: o.customer_po_no,
    customerPoDate: o.customer_po_date,
    requestedDate: o.requested_date,
    committedDate: o.committed_date,
    isLate: isLateOrder({ status: o.status, deliveryStatus: o.delivery_status, dueDate: dueDateOf(o) }, day),
    submittedAt: o.submitted_at,
    warehouseId: o.warehouse_id,
    invoicePolicy: o.invoice_policy,
    deliveryStatus: o.delivery_status,
    invoiceStatus: o.invoice_status,
    holdReason: o.hold_reason,
    confirmedAt: o.confirmed_at,
    creditCheckResult: o.credit_check_result,
    creditTotal: o.credit_total,
    approvalRequestId: o.approval_request_id,
    approvalReason: o.approval_reason,
    proformaNo: o.proforma_no,
    totals: toTotals(o),
    notesCustomer: o.notes_customer,
    notesInternal: o.notes_internal,
    version: o.version,
    createdAt: o.created_at,
  }
}

const notFound = () => new NotFoundError(__('Sipariş bulunamadı.'))

async function load(deps: SalesDeps, ctx: Ctx, id: string, lock = false): Promise<OrderRow> {
  const row = lock ? await deps.t.orders.lockForUpdate({ id }) : await deps.t.orders.findOne({ id })
  if (!row) throw notFound()
  return assertVisible(ctx, deps.t, row, __('sipariş'))
}

export async function orderDetail(deps: SalesDeps, ctx: Ctx, id: string): Promise<SalesOrderDetailDto> {
  const o = await load(deps, ctx, id)
  const [lines, codes, names, moves] = await Promise.all([
    deps.t.orderLines.find({ document_id: id }, { orderBy: [['sequence', 'asc']] }),
    variantCodes(deps),
    customerNames(deps),
    deps.t.moves.find({ order_id: id }, { orderBy: [['created_at', 'asc']] }),
  ])
  return {
    ...toOrder(o, names, today(ctx)),
    lines: lines.map((l) => toOrderLineDto(l, codes, effectiveInvoicePolicy(o.status, o.invoice_policy))),
    moves: moves.map(toMoveDto),
  }
}

function readOrder(input: unknown): SalesOrderInput {
  const r = new InputReader(input)
  const header = readHeader(r)
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const customerPoNo = r.text('customerPoNo', { max: 60 })
  const customerPoDate = date('customerPoDate')
  const requestedDate = date('requestedDate')
  const warehouseId = r.text('warehouseId', { pattern: ID })
  const policy = r.text('invoicePolicy')
  if (policy && policy !== 'ordered' && policy !== 'delivered')
    r.issues.push({ path: 'invoicePolicy', message: __('geçersiz') })
  const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
  r.done()
  return {
    ...header,
    ...(customerPoNo ? { customerPoNo } : {}),
    ...(customerPoDate ? { customerPoDate } : {}),
    ...(requestedDate ? { requestedDate } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(policy ? { invoicePolicy: policy as 'ordered' | 'delivered' } : {}),
    ...(lines.length ? { lines } : {}),
  }
}

/**
 * Siparişin sevk deposu: etkin bir depo olmalı. Depoları göremeyen kullanıcı depoyu değiştiremez;
 * formunda alan olmadığı için kayıtlı depo korunur.
 */
async function resolveWarehouse(deps: SalesDeps, wanted: string | undefined, current: string | null) {
  const fail = (message: string) => new ValidationError(__('Geçersiz girdi'), [{ path: 'warehouseId', message }])
  if (!deps.modules.has('stock')) {
    if (wanted && wanted !== current) throw fail(__('stok modülü kurulu değil'))
    return current
  }
  const all = await deps.stock.warehouses()
  if (!all) {
    if (wanted && wanted !== current) throw fail(__('depoları görme izniniz yok'))
    return current
  }
  if (wanted && !all.some((w) => w.id === wanted)) throw fail(__('etkin depo bulunamadı'))
  return wanted ?? null
}

export async function computeLines(
  deps: SalesDeps,
  ctx: HandlerContext,
  header: { customer_id: string; currency_code: string; document_date: string; pricelist_id: string | null },
  customer: Awaited<ReturnType<typeof resolveHeader>>['customer'],
  lines: readonly SalesLineInput[]
) {
  const [settings, terms] = await Promise.all([loadSettings(deps), customerTermsRow(deps, header.customer_id)])
  const pricelistIds = [terms?.pricelist_id, header.pricelist_id].filter((x): x is string => !!x)
  // Siparişte opsiyonel satır yoktur: işaret yok sayılır.
  return buildLines(
    deps,
    ctx,
    {
      customer,
      currency: header.currency_code,
      date: header.document_date,
      pricelistIds: [...new Set(pricelistIds)],
      discountLevels: settings.discount_levels,
    },
    lines.map((l) => ({ ...l, isOptional: false }))
  )
}

async function writeLines(deps: SalesDeps, ctx: HandlerContext, documentId: string, lines: readonly BuiltLine[]) {
  await deps.t.orderLines.delete({ document_id: documentId })
  for (const l of lines)
    await deps.t.orderLines.insert({
      ...l.row,
      id: ctx.newId(),
      company_id: ctx.companyId!,
      document_id: documentId,
      qty_delivered: '0',
      qty_invoiced: '0',
      qty_returned: '0',
      qty_waived: '0',
      requested_date: '',
      cost_snapshot: null,
    })
}

const idVersion = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  return { r, id, version }
}

/**
 * Liste görünümleri. Durumların yanında iş kuyrukları da vardır: onaya gönderilmiş taslaklar, sevk bekleyenler, teslimi
 * gecikenler ve faturalanacaklar.
 */
function inView(view: string, day: string): Array<TableFilter<OrderRow>> {
  const undelivered = { status: 'confirmed', delivery_status: { in: ['none', 'partial'] } } as const
  if (view === 'submitted') return [{ status: 'draft', submitted_at: { from: '0' } }]
  if (view === 'to_deliver') return [undelivered]
  if (view === 'late')
    return [
      { ...undelivered, committed_date: { from: '0', before: day } },
      { ...undelivered, committed_date: '', requested_date: { from: '0', before: day } },
    ]
  return [{ status: view as OrderRow['status'] }]
}

const OPEN: readonly string[] = ['pending_approval', 'on_hold', 'confirmed']

export function orderQueryHandlers(deps: SalesDeps) {
  const list: QueryHandlerRegistration<ListFilter, SalesOrderDto[]> = {
    query: ListSalesOrders,
    access: O_READ,
    async handle(input, ctx) {
      const where = {
        ...(input?.customerId ? { customer_id: input.customerId } : {}),
      }
      const day = today(ctx)
      const [rows, names, scope] = await Promise.all([
        deps.t.orders.select({
          where,
          ...(input?.status ? { anyOf: [inView(input.status, day)] } : {}),
          orderBy: [
            ['document_date', 'desc'],
            ['number', 'desc'],
          ],
        }),
        customerNames(deps),
        documentScope(ctx, deps.t),
      ])
      return rows.filter(scope).map((o) => toOrder(o, names, day))
    },
  }
  const page: QueryHandlerRegistration<{ status?: string } & { grid: PageRequest }, PageResult<SalesOrderListDto>> = {
    query: PageSalesOrders,
    access: O_READ,
    async handle(input, ctx) {
      const day = today(ctx)
      const found = await tablePage<OrderRow>(
        deps.t.orders,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(ORDER_RESOURCE) } }], open: [{ status: { in: ['draft', 'pending_approval', 'on_hold', 'confirmed'] } }] },
          anyOf: [await documentRule(ctx, deps.t), ...(input.status ? [inView(input.status, day)] : [])],
          orderBy: [
            ['document_date', 'desc'],
            ['number', 'desc'],
          ],
        },
        readPageRequest(new InputReader(input)),
        { number: 'number', ...customerSearch(deps) }
      )
      const [names, users] = await Promise.all([customerNames(deps, found.rows.map((o) => o.customer_id)), deps.refs.users()])
      const rep = new Map(users.map((u) => [u.id, u.name]))
      return { ...found, rows: found.rows.map((o) => ({ ...toOrder(o, names, day), salesRepName: rep.get(o.sales_rep_user_id ?? '') ?? '' })) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SalesOrderDetailDto> = {
    query: GetSalesOrder,
    access: O_READ,
    handle: (input, ctx) => orderDetail(deps, ctx, input.id),
  }
  const open: QueryHandlerRegistration<{ customerId: string }, SalesOrderDto[]> = {
    query: ListOpenOrdersByCustomer,
    access: O_READ,
    async handle(input, ctx) {
      const [rows, names, scope] = await Promise.all([
        deps.t.orders.find({ customer_id: input.customerId }, { orderBy: [['document_date', 'desc']] }),
        customerNames(deps),
        documentScope(ctx, deps.t),
      ])
      return rows
        .filter((o) => OPEN.includes(o.status))
        .filter(scope)
        .map((o) => toOrder(o, names, today(ctx)))
    },
  }
  // Risk hesabı (iş kuralı 5): kayıt kuralından bağımsız, şirketin tüm açık siparişleri sayılır.
  const exposure: QueryHandlerRegistration<
    { customerId: string; excludeOrderId?: string },
    { amount: string; currencyCode: string; orderCount: number }
  > = {
    query: GetOpenOrderExposure,
    access: O_READ,
    async handle(input) {
      const open = await openOrderExposure(deps, input.customerId, input.excludeOrderId)
      return { amount: open.amount.toDecimalString(), currencyCode: LOCAL_CURRENCY, orderCount: open.count }
    },
  }
  const STATUS: Record<string, string> = {
    draft: __('Taslak'),
    pending_approval: __('Onayda'),
    on_hold: __('Bloke'),
    confirmed: __('Onaylı'),
    done: __('Tamamlandı'),
    cancelled: __('İptal'),
  }
  const LEVEL: Record<string, string> = { none: __('Yok'), to_invoice: __('Faturalanacak'), partial: __('Kısmi'), full: __('Tamamı') }
  const exportOrders: QueryHandlerRegistration<ListFilter, SalesOrderExportDto> = {
    query: ExportSalesOrders,
    access: O_EXPORT,
    async handle(input, ctx) {
      const rows = await list.handle(input ?? {}, ctx)
      const columns = [
        { key: 'number', label: __('Sipariş no') },
        { key: 'date', label: __('Tarih') },
        { key: 'customer_code', label: __('Müşteri kodu') },
        { key: 'customer', label: __('Müşteri') },
        { key: 'status', label: __('Durum') },
        { key: 'requested_date', label: __('İstenen teslim') },
        { key: 'committed_date', label: __('Söz verilen teslim') },
        { key: 'customer_po', label: __('Müşteri sipariş no') },
        { key: 'currency', label: __('Para birimi') },
        { key: 'subtotal', label: __('Matrah') },
        { key: 'tax', label: __('KDV') },
        { key: 'total', label: __('Toplam') },
        { key: 'total_local', label: __('Toplam (yerel)') },
        { key: 'delivery', label: __('Sevk') },
        { key: 'invoice', label: __('Fatura') },
      ]
      return {
        columns,
        rows: rows.map((o) => ({
          number: o.number,
          date: o.documentDate,
          customer_code: o.customerCode,
          customer: o.customerName,
          status: STATUS[o.status] ?? o.status,
          requested_date: o.requestedDate,
          committed_date: o.committedDate,
          customer_po: o.customerPoNo,
          currency: o.currencyCode,
          subtotal: o.totals.subtotal,
          tax: o.totals.tax,
          total: o.totals.total,
          total_local: o.totals.totalLocal,
          delivery: LEVEL[o.deliveryStatus] ?? o.deliveryStatus,
          invoice: LEVEL[o.invoiceStatus] ?? o.invoiceStatus,
        })),
      }
    },
  }
  return [list, page, get, open, exposure, exportOrders]
}

export async function createOrder(deps: SalesDeps, ctx: HandlerContext, input: SalesOrderInput): Promise<SalesOrderDetailDto> {
  const terms = await customerTermsRow(deps, input.customerId)
  const { header, customer } = await resolveHeader(deps, ctx, input, terms?.pricelist_id ?? null, ctx.principal?.kind === 'user' ? ctx.principal.userId : null)
  const built = await computeLines(deps, ctx, header, customer, input.lines ?? [])
  if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
  const settings = await loadSettings(deps)
  const id = ctx.newId()
  const now = ctx.now().toISOString()
  const row: OrderRow = {
    id,
    company_id: ctx.companyId!,
    number: draftNumber(id),
    status: 'draft',
    quotation_id: null,
    ...header,
    customer_po_no: input.customerPoNo ?? '',
    customer_po_date: input.customerPoDate ?? '',
    requested_date: input.requestedDate ?? '',
    committed_date: '',
    warehouse_id: await resolveWarehouse(deps, input.warehouseId, null),
    invoice_policy: input.invoicePolicy ?? terms?.invoice_policy ?? settings.default_invoice_policy,
    delivery_status: 'none',
    invoice_status: 'none',
    credit_check_result: '',
    hold_reason: '',
    ...totalsPatch(built.totals, header.currency_code, header.rate),
    confirmed_at: '',
    approval_request_id: null,
    approval_reason: '',
    credit_total: '',
    proforma_no: '',
    submitted_at: '',
    submitted_by: null,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.orders.insert(row)
  await writeLines(deps, ctx, row.id, built.lines)
  ctx.audit.resource(ORDER_RESOURCE, row.id)
  return orderDetail(deps, ctx, row.id)
}

export function orderCommandHandlers(deps: SalesDeps) {
  const create: CommandHandlerRegistration<SalesOrderInput, SalesOrderDetailDto> = {
    command: CreateSalesOrder,
    access: O_CREATE,
    validate: readOrder,
    handle: (input, ctx) => createOrder(deps, ctx, input),
  }

  const update: CommandHandlerRegistration<SalesOrderInput & { id: string; version: number }, SalesOrderDetailDto> = {
    command: UpdateSalesOrder,
    access: O_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { ...readOrder(input), id, version }
    },
    async handle(input, ctx) {
      const before = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.edit, before.status, __('Yalnızca taslak sipariş düzenlenebilir.'))
      const terms = await customerTermsRow(deps, input.customerId)
      const { header, customer } = await resolveHeader(deps, ctx, input, terms?.pricelist_id ?? null)
      const current = await deps.t.orderLines.find({ document_id: before.id }, { orderBy: [['sequence', 'asc']] })
      const built = await computeLines(deps, ctx, header, customer, current.map((l) => lineInput(l, header.customer_id !== before.customer_id)))
      if (built.issues.length)
        throw new ValidationError(__('Satırlar yeni başlıkla hesaplanamadı; satırları düzeltin.'), built.issues)
      await deps.t.orders.updateVersioned({ id: before.id }, input.version, {
        ...header,
        customer_po_no: input.customerPoNo ?? '',
        customer_po_date: input.customerPoDate ?? '',
        requested_date: input.requestedDate ?? '',
        warehouse_id: await resolveWarehouse(deps, input.warehouseId, before.warehouse_id),
        invoice_policy: input.invoicePolicy ?? before.invoice_policy,
        ...totalsPatch(built.totals, header.currency_code, header.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, before.id, built.lines)
      ctx.audit.resource(ORDER_RESOURCE, before.id)
      return orderDetail(deps, ctx, before.id)
    },
  }

  const saveLines: CommandHandlerRegistration<
    { id: string; version: number; lines: SalesLineInput[] },
    SalesOrderDetailDto
  > = {
    command: SaveSalesOrderLines,
    access: O_UPDATE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      const lines = readLines(r, (input as { lines?: unknown } | null)?.lines)
      r.done()
      return { id, version, lines }
    },
    async handle(input, ctx) {
      const o = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.edit, o.status, __('Yalnızca taslak siparişin satırları değişebilir.'))
      const customer = await deps.partners.get(o.customer_id)
      if (!customer) throw new ValidationError(__('Siparişin carisi bulunamadı.'), [])
      const built = await computeLines(deps, ctx, o, customer, input.lines)
      if (built.issues.length) throw new ValidationError(__('Geçersiz girdi'), built.issues)
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        ...totalsPatch(built.totals, o.currency_code, o.rate),
        updated_at: ctx.now().toISOString(),
      })
      await writeLines(deps, ctx, o.id, built.lines)
      ctx.audit.resource(ORDER_RESOURCE, o.id, { lines: { after: built.lines.length } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const confirm: CommandHandlerRegistration<{ id: string; version: number }, SalesOrderDetailDto> = {
    command: ConfirmSalesOrder,
    access: O_CONFIRM,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const draft = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.confirm, draft.status, __('Yalnızca taslak sipariş onaylanabilir.'))
      const lines = await deps.t.orderLines.find({ document_id: draft.id }, { orderBy: [['sequence', 'asc']] })
      const products = lines.filter((l) => l.type === 'product')
      if (products.length === 0) throw new ValidationError(__('Ürün satırı olmayan sipariş onaylanamaz.'), [])
      // Potansiyel müşteri onayla müşteri olur; müşteri kartında vergi kimliği zorunludur.
      const customer = await deps.partners.get(draft.customer_id)
      if (customer?.taxIdMissing)
        throw new ValidationError(__('{name} kartında vergi bilgisi eksik; vergi no ve vergi dairesini (gerçek kişide TCKN) girip yeniden onaylayın.', { name: customer.name }), [])
      // Sürüm denetimi ve artışı (akışın sonraki yazımları aynı kilitli satırda yapılır).
      // Numara onayda verilir; reddedilip yeniden onaylanan belge numarasını korur.
      const number = await issueNumber(draft.number, () => ctx.sequences.next(ORDER_SEQUENCE.code))
      const o = { ...draft, number }
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { number, updated_at: ctx.now().toISOString() })
      await confirmOrder(deps, ctx, o, lines)
      return orderDetail(deps, ctx, o.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number; reason: string }, SalesOrderDetailDto> = {
    command: CancelSalesOrder,
    access: O_CANCEL,
    validate(input) {
      const { r, id, version } = idVersion(input)
      const reason = r.text('reason', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, version, reason }
    },
    async handle(input, ctx) {
      const o = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.cancel, o.status, __('Bu durumdaki sipariş iptal edilemez.'))
      // İş kuralı 9: sevk veya fatura başlamış sipariş iptal edilemez.
      const lines = await deps.t.orderLines.find({ document_id: o.id })
      const blocker = await cancelBlockers(deps, o.id)
      if (blocker) throw new ValidationError(blocker, [])
      await assertNoOpenInvoice(deps, ctx, o)
      if (lines.some((l) => Number(l.qty_delivered) > 0))
        throw new ValidationError(__('Sevk edilmiş sayılan sipariş iptal edilemez; kapatın.'), [])
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        status: 'cancelled',
        hold_reason: input.reason,
        approval_request_id: null,
        invoice_status: 'none',
        updated_at: ctx.now().toISOString(),
      })
      if (o.status === 'pending_approval' && o.approval_request_id)
        await deps.approvals.cancel({
          requestId: o.approval_request_id,
          documentId: o.id,
          comment: __('Sipariş iptal edildi: {reason}', { reason: input.reason }),
        })
      if (o.status !== 'draft') {
        ctx.publish(OrderCancelledV1, { orderId: o.id, number: o.number, customerId: o.customer_id })
        // stock kuruluysa açık sevk emri iptal edilir, rezervasyon çözülür.
        if (deps.modules.has('stock')) await deps.stock.cancel(o.id)
      }
      ctx.audit.resource(ORDER_RESOURCE, o.id, {
        status: { before: o.status, after: 'cancelled' },
        reason: { after: input.reason },
      })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const close: CommandHandlerRegistration<{ id: string; version: number }, SalesOrderDetailDto> = {
    command: CloseSalesOrder,
    access: O_CLOSE,
    validate(input) {
      const { r, id, version } = idVersion(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const o = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.close, o.status, __('Yalnızca onaylı sipariş kapatılabilir.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        status: 'done',
        updated_at: ctx.now().toISOString(),
      })
      ctx.publish(OrderDoneV1, { orderId: o.id, number: o.number, customerId: o.customer_id })
      // Kalan miktar iptal edilir (iş kuralı 9): açık sevk emri kapanır, rezervasyon çözülür.
      const cancelled = deps.modules.has('stock') ? await deps.stock.cancel(o.id) : 0
      if (cancelled)
        await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş kapatıldı; kalan miktarın sevk emri iptal edildi.'))
      ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'done' } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSalesOrder,
    access: O_DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const o = await load(deps, ctx, input.id, true)
      assertStatus(ORDER_ACTIONS.delete, o.status, __('Yalnızca taslak veya iptal edilmiş sipariş silinebilir.'))
      // Onaylanmış siparişin izi kalır: iptal edilse de numarası ve geçmişi silinmez.
      if (o.confirmed_at) throw new DomainError(__('Onaylanmış sipariş iptal edilse de silinemez.'))
      await deps.t.orderLines.delete({ document_id: o.id })
      await deps.t.orders.delete({ id: o.id })
      if (o.quotation_id) await deps.t.quotations.update({ id: o.quotation_id }, { order_id: null })
      ctx.audit.resource(ORDER_RESOURCE, o.id, { number: { before: o.number } })
    },
  }

  return [create, update, saveLines, confirm, cancel, close, remove]
}
