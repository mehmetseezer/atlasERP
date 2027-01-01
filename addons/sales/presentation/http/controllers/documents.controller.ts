/**
 * Satış teklifi ve satış siparişi ekranları (Modül Kitapçığı sales, "Ekranlar ve menü"): liste,
 * kayıt (kimlik bandı, Genel, Satırlar, toplamlar) ve süreç düğmeleri. İki belge aynı kalıbı
 * paylaşır; farklar `KINDS` tablosundadır.
 */
import { ConcurrencyError, __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelSalesOrder,
  CloseSalesOrder,
  CopySalesDocument,
  ConfirmQuotation,
  ConfirmSalesOrder,
  CreateQuotation,
  CreateSalesOrder,
  DeleteQuotation,
  DeleteSalesOrder,
  EmailQuotation,
  EmailSalesOrder,
  GetCustomerCard,
  GetCustomerDefaults,
  GetDocumentEmailDraft,
  GetDocumentPdf,
  GetDocumentMargin,
  GetLineInsights,
  GetOrderDocuments,
  GetOrderInvoicing,
  GetQuotation,
  GetSalesLookups,
  GetSalesOrder,
  GetSalesSettings,
  InvoiceSalesOrder,
  CanRequestOrderDelivery,
  RequestOrderDelivery,
  IssueProforma,
  MarkQuotationLost,
  MarkQuotationWon,
  PlanQuotationFollowUp,
  ReviseQuotation,
  SaveQuotationLines,
  SaveSalesOrderLines,
  SendBackSalesOrder,
  SendQuotation,
  SetOrderPromiseDate,
  SubmitSalesOrder,
  UpdateQuotation,
  UpdateSalesOrder,
  ReleaseSalesOrderHold,
  SalesOrderPanel,
  PageQuotations,
  PageSalesOrders,
  type CustomerCardDto,
  type CustomerDefaultsDto,
  type LineInsightDto,
  type OrderLineDto,
  type QuotationDetailDto,
  type SalesLineDto,
  type SalesLineInput,
  type SalesOrderDetailDto,
  type OrderDocumentsDto,
  type QuotationListDto,
  type SalesOrderListDto,
} from '../../../contracts/index.ts'
import { dmy, documentNo, marginText, trMoney, trPrice, trQty } from '../../../application/format.ts'
import { dueDate } from '../../../application/progress.ts'
import { formFailure, list, str, type FormFailure } from '../form-errors.ts'
import { editedLines, inputNumber, newLine } from '../line-form.ts'
import { orderSteps, orderTodos, quotationSteps, quotationTodos } from '../signals.ts'

export type Kind = 'quotation' | 'order'
type Detail = QuotationDetailDto | SalesOrderDetailDto

const KINDS = translated({
  quotation: {
    prefix: 'quotations',
    plural: 'Satış teklifleri',
    one: 'Satış teklifi',
    fresh: 'Yeni satış teklifi',
    create: 'sales.quotation.create',
    update: 'sales.quotation.update',
    remove: 'sales.quotation.delete',
  },
  order: {
    prefix: 'orders',
    plural: 'Satış siparişleri',
    one: 'Satış siparişi',
    fresh: 'Yeni satış siparişi',
    create: 'sales.order.create',
    update: 'sales.order.update',
    remove: 'sales.order.delete',
  },
} as const)

export const QUOTATION_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  sent: { text: 'Gönderildi', variant: 'info' },
  won: { text: 'Kazanıldı', variant: 'success' },
  lost: { text: 'Kaybedildi', variant: 'danger' },
  expired: { text: 'Süresi doldu', variant: 'warning' },
  superseded: { text: 'Yenilendi', variant: 'neutral' },
})
export const ORDER_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  on_hold: { text: 'Bloke', variant: 'danger' },
  confirmed: { text: 'Onaylı', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const CREDIT_RESULT: Record<string, string> = translated({
  ok: 'limit içinde',
  warn: 'limit aşıldı, uyarıyla onaylandı',
  hold: 'limit aşıldı, bloke',
  released: 'bloke kaldırıldı',
})

const TRANSFER_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  waiting: { text: 'Stok bekliyor', variant: 'warning' },
  ready: { text: 'Sevke hazır', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const INVOICE_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const DELIVERY_LEVEL: Record<string, { text: string; variant: string }> = translated({
  none: { text: 'Sevk edilmedi', variant: 'neutral' },
  partial: { text: 'Kısmen', variant: 'warning' },
  full: { text: 'Sevk edildi', variant: 'success' },
})
const INVOICE_LEVEL: Record<string, { text: string; variant: string }> = translated({
  none: { text: 'Faturalanmadı', variant: 'neutral' },
  to_invoice: { text: 'Faturalanacak', variant: 'info' },
  partial: { text: 'Kısmen', variant: 'warning' },
  full: { text: 'Faturalandı', variant: 'success' },
})
const RETURN_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  confirmed: { text: 'Onaylı', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
/** Durum olmayan liste görünümleri: iş kuyrukları */
const WORK_VIEWS: Record<Kind, Record<string, string>> = translated({
  quotation: { follow_up: 'Aranacak' },
  order: { submitted: 'Onaya gönderilen', to_deliver: 'Sevk bekleyen', late: 'Teslimi geciken' },
})

/** Kapanmış belgenin nedeni; açık belgenin konularını "Sırada ne var" söyler. */
function closedBanner(doc: Detail, reasons: ReadonlyArray<{ id: string; name: string }>): string {
  if (doc.status === 'cancelled' && 'holdReason' in doc) return __('Sipariş iptal edildi. {reason}', { reason: doc.holdReason }).trim()
  if (doc.status === 'superseded') return __('Bu sürüm yenilendi; geçerli olan Revizyonlar bölümündeki son sürümdür.')
  if (doc.status !== 'lost' || !('lostReasonId' in doc)) return ''
  const reason = reasons.find((r) => r.id === doc.lostReasonId)?.name ?? ''
  return __('Teklif kaybedildi. {reason}', { reason: [reason, doc.lostNote].filter(Boolean).join(': ') }).trim()
}

/** Siparişten doğan belgeler, tarih sırasıyla */
function documentRows(ctx: HttpRequestContext, d: OrderDocumentsDto | null, today: string) {
  const rows = [
    ...(d?.deliveries ?? []).map((t) => ({
      at: t.doneDate || t.scheduledDate,
      kind: t.isReturn ? __('İade girişi') : __('Sevk emri'),
      number: t.number || __('Taslak'),
      href: `/stock/transfers/${t.id}`,
      amount: '',
      residual: '',
      badge: TRANSFER_STATUS[t.status]!,
    })),
    ...(d?.invoices ?? []).map((i) => {
      const open = Number(i.residual) > 0
      const paid = open
        ? i.dueDate < today
          ? { text: __('Vadesi geçti'), variant: 'danger' }
          : { text: __('Vade {date}', { date: dmy(i.dueDate) }), variant: 'info' }
        : { text: i.isReturn ? __('Kapandı') : __('Tahsil edildi'), variant: 'success' }
      return {
        at: i.date,
        kind: i.isReturn ? __('İade faturası') : __('Fatura'),
        number: i.number || __('Taslak'),
        href: invoiceUrl(i.id),
        amount: `${trMoney(i.payable)} ${i.currencyCode}`,
        residual: open ? `${trMoney(i.residual)} ${i.currencyCode}` : '',
        badge: INVOICE_STATUS[i.status] ?? paid,
      }
    }),
    ...(d?.returns ?? []).map((r) => ({ at: r.date, kind: __('İade'), number: r.number, href: ctx.url('returns.show', { id: r.id }), amount: '', residual: '', badge: RETURN_STATUS[r.status] ?? { text: r.status, variant: 'neutral' } })),
  ]
  return rows.sort((a, b) => a.at.localeCompare(b.at)).map((r) => ({ ...r, date: dmy(r.at) }))
}

/** Müşteri kutusu: satışçının karar verirken baktığı tutarlar (TRY) */
function customerBox(ctx: HttpRequestContext, card: CustomerCardDto | null) {
  if (!card) return null
  const limit = Number(card.creditLimit ?? 0)
  const used = limit > 0 && card.available !== null ? Math.round(((limit - Number(card.available)) / limit) * 100) : null
  return {
    href: `/contacts/partners/${card.customerId}`,
    items: [
      { label: __('Risk durumu'), value: card.riskStatus === 'blocked' ? __('Bloke') : card.riskStatus === 'watch' ? __('İzlemede') : __('Normal'), tone: card.riskStatus === 'blocked' ? 'danger' : card.riskStatus === 'watch' ? 'warning' : undefined },
      ...(card.balance === null ? [] : [{ label: __('Açık bakiye'), value: trMoney(card.balance) }]),
      ...(Number(card.overdue ?? 0) > 0 ? [{ label: __('Vadesi geçen'), value: trMoney(card.overdue!), tone: 'danger' }] : []),
      { label: __('Faturalanmamış sipariş'), value: trMoney(card.openOrders) },
      ...(card.creditLimit === null ? [] : [{ label: __('Kredi limiti'), value: trMoney(card.creditLimit) }]),
      ...(card.available === null ? [] : [{ label: __('Kalan limit'), value: trMoney(card.available), tone: Number(card.available) <= 0 ? 'danger' : undefined }]),
    ],
    meter: used === null ? null : { value: used, variant: used >= 100 ? 'danger' : used >= 80 ? 'warning' : 'primary', label: __('Limit kullanımı') },
    recent: card.recentOrders.map((o) => ({ href: ctx.url('orders.show', { id: o.id }), number: o.number, date: dmy(o.date), total: `${trMoney(o.total)} ${o.currencyCode}` })),
  }
}

export const invoiceUrl = (id: string) => `/finance/invoices/${id}`

const statusOf = (kind: Kind) => (kind === 'quotation' ? QUOTATION_STATUS : ORDER_STATUS)

const rateLabel = (r: string) => {
  const [n, d] = r.split('/').map(Number)
  if (!d || !n) return '%0'
  return `%${trQty(String(Math.round((n / d) * 10000) / 100))}`
}

// --- Liste -----------------------------------------------------------------------------------

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'customer', label: 'Müşteri' },
  { value: 'customerCode', label: 'Müşteri kodu' },
])

export function index(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const k = KINDS[kind]
    const status = typeof ctx.query.status === 'string' ? ctx.query.status : ''
    const grid = pageRequest(ctx.query, FIELDS)
    const filter = { ...(status ? { status } : {}), grid }
    const [page, canCreate, canExport] = await Promise.all([
      kind === 'quotation'
        ? ctx.queries.ask(PageQuotations, filter)
        : ctx.queries.ask(PageSalesOrders, filter),
      ctx.can(k.create),
      kind === 'order' ? ctx.can('sales.order.export') : Promise.resolve(false),
    ])
    const labels = statusOf(kind)
    const today = localDate(new Date())
    return respond.view('sales::documents/index', {
      kind,
      title: k.plural,
      status,
      statusLabel: status ? (WORK_VIEWS[kind][status] ?? labels[status]?.text ?? status) : '',
      canCreate,
      canExport,
      ...pageGrid(grid, page, FIELDS, (d: QuotationListDto | SalesOrderListDto) => ({
        id: d.id,
        number: documentNo(d),
        customer: d.customerName || d.customerId,
        customerCode: d.customerCode,
        date: dmy(d.documentDate),
        rep: d.salesRepName,
        extraDate: 'validUntil' in d ? dmy(d.validUntil) : dmy(dueDate({ committed_date: d.committedDate, requested_date: d.requestedDate })),
        late: 'isLate' in d && d.isLate,
        followUp: 'followUpDate' in d && d.status === 'sent' ? dmy(d.followUpDate) : '',
        followUpDue: 'followUpDate' in d && d.status === 'sent' && !!d.followUpDate && d.followUpDate <= today,
        // Sevk ve fatura yalnızca onaylanan siparişte anlamlıdır.
        delivery: 'deliveryStatus' in d && (d.status === 'confirmed' || d.status === 'done') ? DELIVERY_LEVEL[d.deliveryStatus] : null,
        invoice: 'invoiceStatus' in d && (d.status === 'confirmed' || d.status === 'done') ? INVOICE_LEVEL[d.invoiceStatus] : null,
        submitted: 'submittedAt' in d && d.status === 'draft' && !!d.submittedAt,
        total: `${trMoney(d.totals.total)} ${d.currencyCode}`,
        badge: labels[d.status] ?? { text: d.status, variant: 'neutral' },
      })),
      workViews: Object.entries(WORK_VIEWS[kind]).map(([value, text]) => ({ value, text, href: `${ctx.url(`${k.prefix}.index`)}?status=${value}` })),
      statusFilters: Object.entries(labels)
        .filter(([s]) => s !== 'pending_approval')
        .map(([value, l]) => ({ value, text: l.text, href: `${ctx.url(`${k.prefix}.index`)}?status=${value}` })),
      links: {
        create: ctx.url(`${k.prefix}.new`),
        all: ctx.url(`${k.prefix}.index`),
        export: kind === 'order' ? `${ctx.url('orders.export')}${status ? `?status=${status}` : ''}` : '',
        show: (id: string) => ctx.url(`${k.prefix}.show`, { id }),
      },
    })
  }
}

// --- Kayıt -----------------------------------------------------------------------------------

type Values = Record<string, string>

const headerValues = (ctx: HttpRequestContext): Values => {
  const keys = [
    'customerId',
    'contactPersonId',
    'invoiceAddressId',
    'deliveryAddressId',
    'documentDate',
    'validUntil',
    'currencyCode',
    'pricelistId',
    'paymentTermId',
    'incoterm',
    'salesRepUserId',
    'customerPoNo',
    'customerPoDate',
    'requestedDate',
    'warehouseId',
    'invoicePolicy',
    'notesCustomer',
    'notesInternal',
  ]
  return Object.fromEntries(keys.map((key) => [key, str(ctx.body[key])]))
}

/** Boş alanlar gönderilmez: komut varsayılanı cari kartından ve ayarlardan alır. */
const headerInput = (kind: Kind, v: Values) => {
  const allowed =
    kind === 'quotation'
      ? ['validUntil']
      : ['customerPoNo', 'customerPoDate', 'requestedDate', 'warehouseId', 'invoicePolicy']
  const common = [
    'contactPersonId',
    'invoiceAddressId',
    'deliveryAddressId',
    'documentDate',
    'currencyCode',
    'pricelistId',
    'paymentTermId',
    'incoterm',
    'salesRepUserId',
    'notesCustomer',
    'notesInternal',
  ]
  const out: Record<string, string> = { customerId: v.customerId ?? '' }
  for (const key of [...common, ...allowed]) if (v[key]) out[key] = v[key]
  return out as { customerId: string } & Record<string, string>
}

const valuesOf = (d: Detail): Values => ({
  customerId: d.customerId,
  contactPersonId: d.contactPersonId ?? '',
  invoiceAddressId: d.invoiceAddressId ?? '',
  deliveryAddressId: d.deliveryAddressId ?? '',
  documentDate: d.documentDate,
  validUntil: 'validUntil' in d ? d.validUntil : '',
  currencyCode: d.currencyCode,
  pricelistId: d.pricelistId ?? '',
  paymentTermId: d.paymentTermId ?? '',
  incoterm: d.incoterm ?? '',
  salesRepUserId: d.salesRepUserId ?? '',
  customerPoNo: 'customerPoNo' in d ? d.customerPoNo : '',
  customerPoDate: 'customerPoDate' in d ? d.customerPoDate : '',
  requestedDate: 'requestedDate' in d ? d.requestedDate : '',
  warehouseId: 'warehouseId' in d ? (d.warehouseId ?? '') : '',
  invoicePolicy: 'invoicePolicy' in d ? d.invoicePolicy : '',
  notesCustomer: d.notesCustomer,
  notesInternal: d.notesInternal,
})

interface FormExtra {
  mail?: { values: Values; failure: FormFailure }
  failure?: FormFailure
  /** Satır bölümünün gönderilen değerleri ve hataları */
  line?: { values: Values; edits: Values; failure: FormFailure; errors: Record<string, string> }
  saved?: string
}

async function load(kind: Kind, ctx: HttpRequestContext): Promise<Detail> {
  return kind === 'quotation'
    ? ctx.queries.ask(GetQuotation, { id: ctx.params.id! })
    : ctx.queries.ask(GetSalesOrder, { id: ctx.params.id! })
}

async function form(
  kind: Kind,
  ctx: HttpRequestContext,
  doc: Detail | undefined,
  values: Values,
  extra: FormExtra,
  status?: number
): Promise<HttpResponse> {
  const k = KINDS[kind]
  const [lookups, settings, canCreate, canUpdate, canDelete, perms] = await Promise.all([
    ctx.queries.ask(GetSalesLookups, {}),
    ctx.queries.ask(GetSalesSettings, {}),
    ctx.can(k.create),
    ctx.can(k.update),
    ctx.can(k.remove),
    Promise.all(
      (kind === 'quotation'
        ? ['sales.quotation.send', 'sales.quotation.confirm']
        : [
            'sales.order.confirm',
            'sales.order.cancel',
            'sales.order.close',
            'sales.order.release-hold',
            'sales.return.create',
          ]
      ).map(async (p) => [p, await ctx.can(p)] as const)
    ),
  ])
  const can = Object.fromEntries(perms) as Record<string, boolean>
  let defaults: CustomerDefaultsDto | undefined
  if (doc) {
    try {
      defaults = await ctx.queries.ask(GetCustomerDefaults, { customerId: doc.customerId })
    } catch {
      defaults = undefined
    }
  }
  const s = doc?.status ?? 'draft'
  const open = kind === 'quotation' ? s === 'draft' || s === 'sent' : s === 'draft'
  const editable = (doc ? canUpdate : canCreate) && open
  const labels = statusOf(kind)
  const unitName = new Map(lookups.units.map((u) => [u.code, u.name]))
  const variantName = new Map(lookups.variants.map((v) => [v.id, v.name]))
  const lines = (doc?.lines ?? []) as readonly SalesLineDto[]
  const order = doc && kind === 'order' ? (doc as SalesOrderDetailDto) : undefined
  const products = (doc?.lines ?? []).filter((l) => l.type === 'product').length
  const seesOrders = doc ? await ctx.can('sales.order.read') : false
  const [card, insights, documents] = await Promise.all([
    doc && seesOrders ? ctx.queries.ask(GetCustomerCard, { customerId: doc.customerId, ...(kind === 'order' ? { excludeOrderId: doc.id } : {}) }).catch(() => null) : null,
    doc && seesOrders && open && products ? ctx.queries.ask(GetLineInsights, { kind, id: doc.id }) : ([] as LineInsightDto[]),
    doc && kind === 'order' && s !== 'draft' ? ctx.queries.ask(GetOrderDocuments, { id: doc.id }) : null,
  ])
  const convertHref = doc && kind === 'quotation' ? ctx.url('quotations.convert', { id: doc.id }) : ''
  const invoicing = doc && kind === 'order' ? await ctx.queries.ask(GetOrderInvoicing, { id: doc.id }) : { canInvoice: false, openInvoiceId: null }
  // Sevk emri stokta iptal edilmişse kalan miktar için yenisi açılır.
  const canRequestDelivery = !!doc && kind === 'order' && !!can['sales.order.confirm'] && (await ctx.queries.ask(CanRequestOrderDelivery, { id: doc.id }))
  const actions: Array<{ text: string; icon: string; form?: string; href?: string; variant?: string; group?: string }> =
    []
  if (doc && kind === 'quotation') {
    if (open && products && can['sales.quotation.send']) actions.push({ text: s === 'sent' ? __('Yeniden gönderildi işaretle') : __('Gönderildi işaretle'), icon: 'ti ti-send', form: 'act-send' })
    if ((s === 'sent' || s === 'expired') && canUpdate) actions.push({ text: __('Revize et'), icon: 'ti ti-versions', form: 'act-revise' })
    if (products && !(doc as QuotationDetailDto).orderId && (open || s === 'won') && can['sales.quotation.confirm'])
      actions.push({ text: __('Siparişe çevir'), icon: 'ti ti-shopping-cart', href: convertHref, variant: 'primary' })
    if (open && can['sales.quotation.confirm']) {
      actions.push({ text: __('Kazanıldı'), icon: 'ti ti-circle-check', form: 'act-won' })
    }
    if (open && canUpdate) actions.push({ text: __('Kaybedildi'), icon: 'ti ti-circle-x', href: '#lost' })
  }
  if (doc && kind === 'order') {
    const submitted = !!(doc as SalesOrderDetailDto).submittedAt
    if (s === 'draft' && products && canUpdate && !submitted && !can['sales.order.confirm'])
      actions.push({ text: __('Onaya gönder'), icon: 'ti ti-send', group: __('Onay'), form: 'act-submit', variant: 'primary' })
    if (s === 'draft' && submitted && can['sales.order.confirm']) actions.push({ text: __('Geri ver'), icon: 'ti ti-arrow-back-up', group: __('Onay'), href: '#send-back' })
    if (s === 'draft' && can['sales.order.confirm'])
      actions.push({
        text: __('Onayla'),
        icon: 'ti ti-circle-check',
        group: __('Onay'),
        form: 'act-confirm',
        variant: 'primary',
      })
    if (s === 'on_hold' && can['sales.order.release-hold'])
      actions.push({
        text: __('Bloke kaldır'),
        icon: 'ti ti-lock-open',
        group: __('Onay'),
        href: '#release',
        variant: 'primary',
      })
    if (s === 'confirmed' && can['sales.order.close'])
      actions.push({ text: __('Kapat'), icon: 'ti ti-lock', form: 'act-close' })
    if (['draft', 'on_hold', 'confirmed', 'pending_approval'].includes(s) && can['sales.order.cancel'])
      actions.push({ text: __('İptal et'), icon: 'ti ti-ban', href: '#cancel' })
    if (canRequestDelivery)
      actions.push({ text: __('Sevk emri aç'), icon: 'ti ti-truck-delivery', form: 'act-deliver' })
    // Faturala (iş kuralı 8): finance kurulu değilse düğme gizlidir; açık taslak varsa ona gidilir.
    if (invoicing.openInvoiceId)
      actions.push({
        text: __('Taslak faturayı aç'),
        icon: 'ti ti-file-invoice',
        href: invoiceUrl(invoicing.openInvoiceId),
      })
    else if (invoicing.canInvoice) actions.push({ text: __('Faturala'), icon: 'ti ti-file-invoice', form: 'act-invoice' })
    const returnable = (doc.lines as readonly OrderLineDto[]).some(
      (l) => l.type === 'product' && Number(l.qtyDelivered) > Number(l.qtyReturned)
    )
    if ((s === 'confirmed' || s === 'done') && returnable && can['sales.return.create'])
      actions.push({
        text: __('İade oluştur'),
        icon: 'ti ti-arrow-back-up',
        href: `${ctx.url('returns.new')}?orderId=${doc.id}`,
      })
  }
  if (doc && canCreate && products) actions.push({ text: __('Kopyala'), icon: 'ti ti-copy', form: 'act-copy' })
  // Proforma (iş kuralı 12): numara ilk basışta verilir, sonra aynı numara kullanılır.
  if (doc && doc.lines.some((l) => l.type === 'product') && !(kind === 'order' && s === 'cancelled'))
    actions.push({ text: __('Proforma'), icon: 'ti ti-printer', form: 'act-proforma', group: __('Çıktı') })
  // A4 belge çıktısı (Modül Kitapçığı 03 "Yazdırma"): yazdırma etkinlik akışına düşer.
  if (doc)
    actions.push({
      text: __('Yazdır'),
      icon: 'ti ti-printer',
      href: ctx.url(`${k.prefix}.print`, { id: doc.id }),
      group: __('Çıktı'),
    })
  const hasProducts = !!doc && doc.lines.some((l) => l.type === 'product')
  if (doc && hasProducts) actions.push({ text: 'PDF', icon: 'ti ti-file-type-pdf', href: ctx.url(`${k.prefix}.pdf`, { id: doc.id }), group: __('Çıktı') })
  // Taslak teklif de gönderilebilir (gönderildi olur); siparişte yalnızca onaylı belge gider.
  const mailable =
    hasProducts &&
    (kind === 'quotation' ? open && (s === 'sent' || !!can['sales.quotation.send']) : s === 'confirmed' || s === 'done') &&
    (await ctx.can(`sales.${kind}.write-message`))
  const email = doc && mailable ? await ctx.queries.ask(GetDocumentEmailDraft, { kind, id: doc.id }) : null
  if (email) actions.push({ text: __('E-posta ile gönder'), icon: 'ti ti-mail-forward', href: '#email', group: __('Çıktı') })
  const quotation = doc && kind === 'quotation' ? (doc as QuotationDetailDto) : undefined
  const orderContext = order ? { order, card, insights, documents, invoicing, canRequestDelivery, can: { ...can, 'sales.order.update': !!canUpdate } } : undefined
  const steps = orderContext ? orderSteps(orderContext) : quotation ? quotationSteps(quotation) : []
  const todos = orderContext
    ? orderTodos(orderContext)
    : quotation
      ? quotationTodos({ quotation, insights, can: { ...can, 'sales.quotation.update': !!canUpdate }, canEmail: !!email?.canSend, convertHref })
      : []
  // Konunun düğmesi sayfadaki süreç formunu gönderir; formu yoksa düğme de yoktur.
  const forms = new Set(actions.map((a) => a.form))
  const insight = new Map(insights.map((i) => [i.lineId, i]))
  const now = localDate(new Date())
  const promisable = !!order && !!can['sales.order.confirm'] && ['draft', 'on_hold', 'pending_approval', 'confirmed'].includes(s) && order.deliveryStatus !== 'full'
  const deletable =
    doc &&
    canDelete &&
    (kind === 'quotation'
      ? s === 'draft'
      : s === 'draft' || (s === 'cancelled' && !(doc as SalesOrderDetailDto).confirmedAt))
  const customer = lookups.customers.find((c) => c.id === (doc?.customerId ?? values.customerId))
  const opt = <T>(items: readonly T[], map: (t: T) => { value: string; label: string; sublabel?: string }) =>
    items.map(map)
  const margin = doc ? await ctx.queries.ask(GetDocumentMargin, { kind, id: doc.id }) : null
  const lineMargins = new Map((margin?.lines ?? []).map((l) => [l.lineId, l.margin]))
  const revisions = doc && 'revisions' in doc && doc.revisions.length > 1 ? doc.revisions : []
  const panels = doc && kind === 'order' ? await ctx.panels(SalesOrderPanel, { orderId: doc.id, customerId: doc.customerId, status: doc.status }) : []
  return respond.view(
    'sales::documents/form',
    {
      panels,
      email: email ? { ...email, ...extra.mail?.values, failure: extra.mail?.failure } : null,
      showMargin: !!margin,
      steps,
      todos: todos.map((t) => (t.action?.form && !forms.has(t.action.form) ? { ...t, action: null } : t)),
      documents: documentRows(ctx, documents, now),
      customerBox: customerBox(ctx, card),
      promise: promisable ? { value: order.committedDate || order.requestedDate, given: !!order.committedDate, late: order.isLate, min: now } : null,
      followUp: quotation && s === 'sent' && canUpdate ? { date: quotation.followUpDate > now ? quotation.followUpDate : '', note: '', due: !!quotation.followUpDate && quotation.followUpDate <= now, min: now } : null,
      sendBack: !!order && s === 'draft' && !!order.submittedAt && !!can['sales.order.confirm'],
      margin: margin?.total
        ? { ...marginText(margin.total), missing: margin.missingCount, frozen: margin.frozen }
        : null,
      revisions: revisions.map((r) => ({
        label: __('Revizyon {revision}', { revision: r.revision }),
        current: r.id === doc!.id,
        date: dmy(r.documentDate),
        total: `${trMoney(r.total)} ${r.currencyCode}`,
        badge: labels[r.status] ?? { text: r.status, variant: 'neutral' },
        href: ctx.url('quotations.show', { id: r.id }),
      })),
      numberText: doc ? documentNo(doc) : '',
      kind,
      k,
      doc: doc ?? null,
      values,
      editable,
      open,
      locked: !editable,
      ...extra,
      deletable: !!deletable,
      actions,
      discountLevels: settings.discountLevels,
      badge: doc && 'submittedAt' in doc && doc.status === 'draft' && doc.submittedAt ? { text: __('Onaya gönderildi'), variant: 'warning' } : doc ? (labels[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      customer,
      defaults: defaults ?? null,
      lines: lines.map((l) => ({
        ...l,
        name: l.variantId ? (variantName.get(l.variantId) ?? l.description) : l.description,
        qtyText: trQty(l.qty),
        unitName: unitName.get(l.uomCode ?? '') ?? l.uomCode ?? '',
        priceText: trPrice(l.unitPrice),
        listText: l.listPrice ? trPrice(l.listPrice) : '',
        edit: {
          qty: extra.line?.edits[`qty_${l.id}`] ?? inputNumber(l.qty),
          price: extra.line?.edits[`price_${l.id}`] ?? inputNumber(l.unitPrice, 2),
          discount: extra.line?.edits[`discount_${l.id}`] ?? l.discounts.filter((d) => Number(d) > 0).map((d) => inputNumber(d)).join('+'),
          description: extra.line?.edits[`description_${l.id}`] ?? l.description,
        },
        stock: insightText(insight.get(l.id)),
        discountText: Number(l.discountPercent) > 0 ? `%${trQty(l.discountPercent)}` : '',
        discountDetail: [
          l.discounts
            .filter((d) => Number(d) > 0)
            .map((d) => `%${trQty(d)}`)
            .join(' + '),
          l.agreementCodes.length ? __('İskonto anlaşması: {agreementCodes}', { agreementCodes: l.agreementCodes.join(', ') }) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        agreements: l.agreementCodes.join(', '),
        margin: marginText(lineMargins.get(l.id) ?? null),
        taxText: l.exemptionCode ? __('İstisna {exemptionCode}', { exemptionCode: l.exemptionCode }) : rateLabel(l.taxRate),
        subtotalText: trMoney(l.subtotal),
        totalText: trMoney(l.total),
        delivered: 'qtyDelivered' in l ? trQty((l as OrderLineDto).qtyDelivered) : '',
        invoiced: 'qtyInvoiced' in l ? trQty((l as OrderLineDto).qtyInvoiced) : '',
        toInvoice: 'qtyToInvoice' in l ? trQty((l as OrderLineDto).qtyToInvoice) : '',
      })),
      fulfilment: order ? order.moves.length > 0 : false,
      moves: (order?.moves ?? []).map((m) => ({
        ...m,
        kindText: m.kind === 'delivery' ? __('Sevk') : __('Fatura'),
        qtyText: trQty(m.qty),
        line: lines.find((l) => l.id === m.lineId)?.sequence ?? '',
        at: dmy(m.at.slice(0, 10)),
      })),
      banner: doc ? closedBanner(doc, lookups.lostReasons) : '',
      credit:
        order && order.creditTotal
          ? {
              label: __('Kredi kontrolü'),
              value: `${trMoney(order.creditTotal)} TRY · ${CREDIT_RESULT[order.creditCheckResult] ?? order.creditCheckResult}`,
            }
          : null,
      totals: doc
        ? {
            rows: [
              { label: __('Brüt'), value: trMoney(String(Number(doc.totals.subtotal) + Number(doc.totals.discount))) },
              { label: __('İskonto'), value: trMoney(doc.totals.discount) },
              { label: __('Matrah'), value: trMoney(doc.totals.subtotal) },
              { label: __('KDV'), value: trMoney(doc.totals.tax) },
              ...(Number(doc.totals.withholding) > 0
                ? [{ label: __('KDV tevkifatı'), value: `−${trMoney(doc.totals.withholding)}` }]
                : []),
            ],
            grand: { label: __('Genel toplam ({currencyCode})', { currencyCode: doc.currencyCode }), value: trMoney(doc.totals.total) },
            local:
              doc.currencyCode === 'TRY'
                ? ''
                : `${trMoney(doc.totals.totalLocal)} TRY (kur ${decimalText(doc.rate)})`,
          }
        : null,
      text: {
        date: dmy(doc?.documentDate ?? ''),
        validUntil: doc && 'validUntil' in doc ? dmy(doc.validUntil) : '',
        requested: doc && 'requestedDate' in doc ? dmy(doc.requestedDate) : '',
        promised: order?.committedDate ? dmy(order.committedDate) : '',
        poNo: order?.customerPoNo ?? '',
        rep: lookups.users.find((u) => u.id === doc?.salesRepUserId)?.name ?? '',
      },
      options: {
        customers: opt(lookups.customers, (c) => ({ value: c.id, label: c.name, sublabel: c.code })),
        variants: opt(lookups.variants, (v) => ({ value: v.id, label: v.name, sublabel: v.code })),
        pricelists: opt(lookups.pricelists, (p) => ({ value: p.id, label: p.name, sublabel: p.currencyCode })),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        paymentTerms: opt(lookups.paymentTerms, (t) => ({ value: t.id, label: t.name })),
        incoterms: opt(lookups.incoterms, (t) => ({ value: t.code, label: `${t.code} · ${t.name}` })),
        users: opt(lookups.users, (u) => ({ value: u.id, label: u.name })),
        units: opt(lookups.units, (u) => ({ value: u.code, label: u.name, sublabel: u.code })),
        lostReasons: opt(lookups.lostReasons, (r) => ({ value: r.id, label: r.name })),
        warehouses: opt(lookups.warehouses, (w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        addresses: (defaults?.addresses ?? []).map((a) => ({ value: a.id, label: a.text })),
        people: (defaults?.people ?? []).map((p) => ({ value: p.id, label: p.name })),
        lineTypes: [
          { value: 'product', label: __('Ürün') },
          { value: 'section', label: __('Başlık') },
          { value: 'note', label: __('Not') },
        ],
        policies: [
          { value: 'ordered', label: __('Sipariş miktarı') },
          { value: 'delivered', label: __('Sevk edilen miktar') },
        ],
      },
      links: {
        index: ctx.url(`${k.prefix}.index`),
        action: doc ? ctx.url(`${k.prefix}.update`, { id: doc.id }) : ctx.url(`${k.prefix}.store`),
        lines: doc ? ctx.url(`${k.prefix}.lines.store`, { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? ctx.url(`${k.prefix}.lines.remove`, { id: doc.id, lineId }) : ''),
        act: (action: string) => (doc ? ctx.url(`${k.prefix}.act`, { id: doc.id, action }) : ''),
        remove: doc ? ctx.url(`${k.prefix}.delete`, { id: doc.id }) : '',
        order: doc && 'orderId' in doc && doc.orderId ? ctx.url('orders.show', { id: doc.orderId }) : '',
        quotation:
          doc && 'quotationId' in doc && doc.quotationId ? ctx.url('quotations.show', { id: doc.quotationId }) : '',
      },
    },
    status
  )
}

export function create(kind: Kind) {
  return (ctx: HttpRequestContext) => {
    const customerId = typeof ctx.query.customer === 'string' ? ctx.query.customer : ''
    return form(kind, ctx, undefined, { customerId }, {})
  }
}

export function store(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const v = headerValues(ctx)
    try {
      const doc =
        kind === 'quotation'
          ? await ctx.commands.dispatch(CreateQuotation, headerInput(kind, v))
          : await ctx.commands.dispatch(CreateSalesOrder, headerInput(kind, v))
      return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: doc.id })}?saved=created`)
    } catch (error) {
      return form(kind, ctx, undefined, v, { failure: formFailure(error) }, 422)
    }
  }
}

const SAVED: Record<string, string> = translated({
  created: 'Belge açıldı. Şimdi satırları ekleyin.',
  header: 'Belge kaydedildi.',
  lines: 'Satırlar güncellendi; tutarlar yeniden hesaplandı.',
  send: 'Teklif gönderildi olarak işaretlendi.',
  email: 'E-posta gönderim kuyruğuna alındı. Durumunu Yazışma sekmesinde görebilirsiniz.',
  revise: 'Yeni revizyon taslak olarak açıldı; önceki sürüm kapandı.',
  won: 'Teklif kazanıldı olarak işaretlendi.',
  lost: 'Teklif kaybedildi olarak kapatıldı.',
  confirm: 'Sipariş onaylandı.',
  close: 'Sipariş kapatıldı.',
  cancel: 'Sipariş iptal edildi.',
  deliver: 'Kalan miktar için sevk emri açıldı.',
  converted: 'Tekliften sipariş açıldı. Teklifteki fiyatlar aynen geçti.',
  submit: 'Sipariş onaya gönderildi. Sonucu size bildirilecek.',
  'send-back': 'Sipariş temsilciye geri verildi.',
  promise: 'Teslim tarihi kaydedildi; açık sevk emri de bu güne alındı.',
  'follow-up': 'Görüşme kaydedildi.',
  copied: 'Kopya bugünün fiyatlarıyla taslak olarak açıldı. Kontrol edip gönderebilirsiniz.',
  partial: 'Kopya bugünün fiyatlarıyla açıldı. Artık satılmayan ürünler alınmadı; adları Etkinlik sekmesinde.',
  release: 'Kredi blokesi kaldırıldı; sipariş onaylandı.',
})
/** Onayla düğmesinin sonucu siparişin vardığı duruma göre söylenir. */
const CONFIRM_RESULT: Record<string, string> = translated({
  confirmed: 'Sipariş onaylandı.',
  done: 'Sipariş onaylandı ve tamamlandı (stok ve finans modülleri kurulu değil).',
  // Onayda ve blokede başarı mesajı gösterilmez: durum bandı nedenini söyler.
  pending_approval: '',
  on_hold: '',
})

export function show(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await load(kind, ctx)
    const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
    const saved = key === 'confirm' ? (CONFIRM_RESULT[doc.status] ?? SAVED.confirm) : (SAVED[key] ?? '')
    return form(kind, ctx, doc, valuesOf(doc), saved ? { saved } : {})
  }
}

/** Kayıtlı satırı komut girdisine çevirir (satır listesi her işlemde bütün gönderilir). */
const asInput = (l: SalesLineDto): SalesLineInput => ({
  type: l.type,
  ...(l.variantId ? { variantId: l.variantId } : {}),
  description: l.description,
  ...(l.type === 'product' ? { qty: l.qty, unitPrice: l.unitPrice } : {}),
  ...(l.uomCode ? { uomCode: l.uomCode } : {}),
  // Anlaşmadan gelen iskonto gönderilmez: komut geçerli anlaşmayı yeniden bulur.
  ...(l.agreementCodes.length ? {} : { discount1: l.discounts[0], discount2: l.discounts[1], discount3: l.discounts[2] }),
  ...(l.isOptional ? { isOptional: true } : {}),
})

async function dispatchLines(kind: Kind, ctx: HttpRequestContext, doc: Detail, lines: SalesLineInput[]) {
  const input = { id: doc.id, version: doc.version, lines }
  if (kind === 'quotation') await ctx.commands.dispatch(SaveQuotationLines, input)
  else await ctx.commands.dispatch(SaveSalesOrderLines, input)
}

/**
 * Başlık ve satırlar tek formdur: hangi düğmeye basılırsa basılsın ekrandaki değişikliklerin tamamı kaydedilir. Yalnızca
 * değişen bölüm gönderilir; satır kaydı başlıktan sonraki sürümle yapılır.
 */
async function saveAll(kind: Kind, ctx: HttpRequestContext, options: { readonly header: boolean; readonly remove?: string }): Promise<HttpResponse> {
  const { prefix } = KINDS[kind]
  let doc = await load(kind, ctx)
  let body = ctx.body
  let remove = options.remove
  const back = (saved: string, anchor = '') => respond.redirect(`${ctx.url(`${prefix}.show`, { id: doc.id })}?saved=${saved}${anchor}`)
  const v = headerValues(ctx)
  const current = valuesOf(doc)
  // Satırlar her kayıtta yeniden yazılır: eski sayfadaki satır alanları artık hiçbir satırla eşleşmez.
  const version = Number(ctx.body.version)
  if (version && version !== doc.version) return form(kind, ctx, doc, current, { failure: formFailure(new ConcurrencyError('')) }, 422)
  const headerChanged = options.header || ('customerId' in ctx.body && Object.keys(v).some((key) => key in ctx.body && v[key] !== current[key]))
  if (headerChanged) {
    try {
      const input = { ...headerInput(kind, v), id: doc.id, version: Number(ctx.body.version) }
      if (kind === 'quotation') await ctx.commands.dispatch(UpdateQuotation, input)
      else await ctx.commands.dispatch(UpdateSalesOrder, input)
    } catch (error) {
      // Satırlarda ve yeni satırda yazılanlar da geri gösterilir.
      const line = { values: newLine(ctx.body)?.values ?? {}, edits: editedLines(doc.lines, ctx.body, asInput).values, failure: { message: '', fields: {} }, errors: {} }
      return form(kind, ctx, doc, v, { failure: formFailure(error), line }, 422)
    }
    const before = doc.lines
    doc = await load(kind, ctx)
    // Başlık kaydı satırları yeniden fiyatlar ve yeni kimlikle yazar; ekrandaki alanlar aynı sıradaki satıra taşınır.
    const moved = new Map(before.map((l, i) => [l.id, doc.lines[i]?.id ?? l.id]))
    body = Object.fromEntries(Object.entries(ctx.body).map(([key, value]) => [key.replace(/_([^_]+)$/, (all, id: string) => (moved.has(id) ? `_${moved.get(id)}` : all)), value]))
    remove = remove && moved.get(remove)
  }
  const edits = editedLines(doc.lines, body, asInput)
  const extra = newLine(ctx.body)
  const kept = edits.lines.filter((_, i) => doc.lines[i]!.id !== remove)
  if (!extra && !remove && !edits.changed) return back(headerChanged ? 'header' : 'lines', headerChanged ? '' : '#lines')
  try {
    await dispatchLines(kind, ctx, doc, [...kept, ...(extra ? [extra.input] : [])])
    return back(options.header ? 'header' : 'lines', options.header ? '' : '#lines')
  } catch (error) {
    const failure = formFailure(error)
    // Hatalar `lines.<sıra>.alan` yolunda gelir: son sıradaki yeni satırın, öncekiler tablodaki satırlarındır.
    const fields: Record<string, string> = {}
    const errors: Record<string, string> = {}
    const ids = doc.lines.filter((l) => l.id !== remove).map((l) => l.id)
    for (const [path, message] of Object.entries(failure.fields)) {
      const m = /^lines\.(\d+)\.(.+)$/.exec(path)
      const id = m ? ids[Number(m[1])] : undefined
      if (id) errors[id] = [errors[id], message].filter(Boolean).join(' · ')
      else fields[m ? m[2]! : path] = message
    }
    return form(kind, ctx, doc, valuesOf(doc), { line: { values: extra?.values ?? {}, edits: edits.values, failure: { ...failure, fields }, errors } }, 422)
  }
}

export const update = (kind: Kind) => (ctx: HttpRequestContext) => saveAll(kind, ctx, { header: true })
export const addLine = (kind: Kind) => (ctx: HttpRequestContext) => saveAll(kind, ctx, { header: false })
export const removeLine = (kind: Kind) => (ctx: HttpRequestContext) => saveAll(kind, ctx, { header: false, remove: ctx.params.lineId! })

/** Siparişe çevirme: müşterinin sipariş numarası ve teslim günü sorulur, opsiyonel satırlar seçilir. */
export async function convert(ctx: HttpRequestContext, posted?: { failure: FormFailure }): Promise<HttpResponse> {
  const q = await ctx.queries.ask(GetQuotation, { id: ctx.params.id! })
  const show = ctx.url('quotations.show', { id: q.id })
  if (q.orderId) return respond.redirect(ctx.url('orders.show', { id: q.orderId }))
  if (!posted && !['draft', 'sent', 'won'].includes(q.status)) return respond.redirect(show)
  const [lookups, insights, card] = await Promise.all([
    ctx.queries.ask(GetSalesLookups, {}),
    ctx.queries.ask(GetLineInsights, { kind: 'quotation', id: q.id }).catch(() => [] as LineInsightDto[]),
    ctx.queries.ask(GetCustomerCard, { customerId: q.customerId }).catch(() => null),
  ])
  const unitName = new Map(lookups.units.map((u) => [u.code, u.name]))
  const stock = new Map(insights.map((i) => [i.lineId, i]))
  const chosen = new Set(list(ctx.body.optionalLineIds))
  return respond.view(
    'sales::documents/convert',
    {
      number: documentNo(q),
      customer: q.customerName,
      total: `${trMoney(q.totals.total)} ${q.currencyCode}`,
      version: q.version,
      failure: posted?.failure ?? null,
      values: { customerPoNo: str(ctx.body.customerPoNo), requestedDate: str(ctx.body.requestedDate) },
      lines: q.lines
        .filter((l) => l.type === 'product')
        .map((l) => ({ id: l.id, code: l.variantCode, name: l.description, qty: `${trQty(l.qty)} ${unitName.get(l.uomCode ?? '') ?? l.uomCode ?? ''}`.trim(), total: trMoney(l.total), optional: l.isOptional, checked: chosen.has(l.id), stock: insightText(stock.get(l.id)) })),
      hasOptional: q.lines.some((l) => l.isOptional),
      customerBox: customerBox(ctx, card),
      today: localDate(new Date()),
      links: { back: show, action: ctx.url('quotations.act', { id: q.id, action: 'confirm' }), index: ctx.url('quotations.index') },
    },
    posted ? 422 : undefined
  )
}

/** Satırın altında gösterilen stok ve son fiyat bilgisi */
function insightText(i: LineInsightDto | undefined) {
  if (!i) return null
  return {
    stock: i.available === null ? '' : __('Stokta {qty}', { qty: trQty(i.available) }),
    incoming: i.incoming !== null && Number(i.incoming) > 0 ? __('yolda {qty}', { qty: trQty(i.incoming) }) : '',
    short: i.short,
    last: i.last ? __('Son satış {price}', { price: trPrice(i.last.unitPrice) }) : '',
    lastHint: i.last ? __('{number}, {date}; iskonto düşülmüş birim fiyat', { number: i.last.number, date: dmy(i.last.date) }) : '',
  }
}

async function proformaRedirect(kind: Kind, ctx: HttpRequestContext, id: string): Promise<HttpResponse> {
  await ctx.commands.dispatch(IssueProforma, { kind, id })
  return respond.redirect(ctx.url(`${KINDS[kind].prefix}.proforma`, { id }))
}

/** Belgenin PDF çıktısı */
export function pdf(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const { filename, data } = await ctx.queries.ask(GetDocumentPdf, { kind, id: ctx.params.id! })
    return { kind: 'download', filename, contentType: 'application/pdf', body: data }
  }
}

async function sendEmail(kind: Kind, ctx: HttpRequestContext, doc: Detail, version: number): Promise<HttpResponse> {
  const values = { recipient: str(ctx.body.recipient), subject: str(ctx.body.subject), body: str(ctx.body.body) }
  try {
    const input = { id: doc.id, version, recipient: values.recipient, subject: values.subject, body: values.body }
    if (kind === 'quotation') await ctx.commands.dispatch(EmailQuotation, input)
    else await ctx.commands.dispatch(EmailSalesOrder, input)
    return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: doc.id })}?saved=email`)
  } catch (error) {
    return form(kind, ctx, doc, valuesOf(doc), { mail: { values, failure: formFailure(error) } }, 422)
  }
}

/** Süreç düğmeleri: gönder, kazanıldı, kaybedildi, siparişe çevir; onayla, kapat, iptal et. */
export function act(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await load(kind, ctx)
    const action = ctx.params.action ?? ''
    const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
    const back = (saved: string) =>
      respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: doc.id })}?saved=${saved}`)
    if (action === 'copy') {
      try {
        const copied = await ctx.commands.dispatch(CopySalesDocument, { kind, id: doc.id })
        return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: copied.id })}?saved=${copied.skipped.length ? 'partial' : 'copied'}`)
      } catch (error) {
        return form(kind, ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
      }
    }
    const note = str(ctx.body.note)
    if (action === 'email') return sendEmail(kind, ctx, doc, ref.version)
    try {
      if (kind === 'quotation') {
        if (action === 'revise') {
          const next = await ctx.commands.dispatch(ReviseQuotation, ref)
          return respond.redirect(`${ctx.url('quotations.show', { id: next.id })}?saved=revise`)
        }
        if (action === 'send') await ctx.commands.dispatch(SendQuotation, ref)
        else if (action === 'won') await ctx.commands.dispatch(MarkQuotationWon, ref)
        else if (action === 'lost')
          await ctx.commands.dispatch(MarkQuotationLost, {
            ...ref,
            reasonId: str(ctx.body.reasonId),
            ...(str(ctx.body.note) ? { note: str(ctx.body.note) } : {}),
          })
        else if (action === 'confirm') {
          const result = await ctx.commands.dispatch(ConfirmQuotation, {
            ...ref,
            optionalLineIds: list(ctx.body.optionalLineIds),
            ...(str(ctx.body.customerPoNo) ? { customerPoNo: str(ctx.body.customerPoNo) } : {}),
            ...(str(ctx.body.requestedDate) ? { requestedDate: str(ctx.body.requestedDate) } : {}),
          })
          return respond.redirect(`${ctx.url('orders.show', { id: result.orderId })}?saved=converted`)
        } else if (action === 'follow-up') await ctx.commands.dispatch(PlanQuotationFollowUp, { ...ref, ...(str(ctx.body.date) ? { date: str(ctx.body.date) } : {}), ...(note ? { note } : {}) })
        else if (action === 'proforma') return await proformaRedirect(kind, ctx, doc.id)
        else return back('')
      } else {
        if (action === 'confirm') await ctx.commands.dispatch(ConfirmSalesOrder, ref)
        else if (action === 'submit') await ctx.commands.dispatch(SubmitSalesOrder, ref)
        else if (action === 'send-back') await ctx.commands.dispatch(SendBackSalesOrder, { ...ref, note })
        else if (action === 'promise') await ctx.commands.dispatch(SetOrderPromiseDate, { ...ref, date: str(ctx.body.date), ...(note ? { note } : {}) })
        else if (action === 'close') await ctx.commands.dispatch(CloseSalesOrder, ref)
        else if (action === 'deliver') await ctx.commands.dispatch(RequestOrderDelivery, ref)
        else if (action === 'invoice')
          return respond.redirect(invoiceUrl((await ctx.commands.dispatch(InvoiceSalesOrder, ref)).invoiceId))
        else if (action === 'release')
          await ctx.commands.dispatch(ReleaseSalesOrderHold, { ...ref, note: str(ctx.body.note) })
        else if (action === 'cancel')
          await ctx.commands.dispatch(CancelSalesOrder, {
            ...ref,
            reason: str(ctx.body.reason),
          })
        else if (action === 'proforma') return await proformaRedirect(kind, ctx, doc.id)
        else return back('')
      }
      return back(action)
    } catch (error) {
      if (kind === 'quotation' && action === 'confirm') return convert(ctx, { failure: formFailure(error) })
      return form(kind, ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }
}

export function destroy(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    try {
      if (kind === 'quotation') await ctx.commands.dispatch(DeleteQuotation, { id: ctx.params.id! })
      else await ctx.commands.dispatch(DeleteSalesOrder, { id: ctx.params.id! })
      return respond.redirect(ctx.url(`${KINDS[kind].prefix}.index`))
    } catch (error) {
      const doc = await load(kind, ctx)
      return form(kind, ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }
}

export function confirmDelete(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await load(kind, ctx)
    const k = KINDS[kind]
    return respond.view('sales::documents/delete', {
      doc,
      title: __('{number} silinsin mi?', { number: doc.number }),
      one: k.one,
      links: {
        show: ctx.url(`${k.prefix}.show`, { id: doc.id }),
        destroy: ctx.url(`${k.prefix}.destroy`, { id: doc.id }),
      },
    })
  }
}
