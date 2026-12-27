/**
 * Satış teklifi ve satış siparişi ekranları (Modül Kitapçığı sales, "Ekranlar ve menü"): liste,
 * kayıt (kimlik bandı, Genel, Satırlar, toplamlar) ve süreç düğmeleri. İki belge aynı kalıbı
 * paylaşır; farklar `KINDS` tablosundadır.
 */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelSalesOrder,
  CloseSalesOrder,
  ConfirmQuotation,
  ConfirmSalesOrder,
  CreateQuotation,
  CreateSalesOrder,
  DeleteQuotation,
  DeleteSalesOrder,
  EmailQuotation,
  EmailSalesOrder,
  GetCustomerDefaults,
  GetDocumentEmailDraft,
  GetDocumentPdf,
  GetDocumentMargin,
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
  ReviseQuotation,
  SaveQuotationLines,
  SaveSalesOrderLines,
  SendQuotation,
  UpdateQuotation,
  UpdateSalesOrder,
  ReleaseSalesOrderHold,
  SalesOrderPanel,
  PageQuotations,
  PageSalesOrders,
  type CustomerDefaultsDto,
  type OrderLineDto,
  type QuotationDetailDto,
  type SalesLineDto,
  type SalesLineInput,
  type SalesOrderDetailDto,
  type QuotationDto,
  type SalesOrderDto,
} from '../../../contracts/index.ts'
import { dmy, documentNo, marginText, trMoney, trPrice, trQty } from '../../../application/format.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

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

/** Kimlik bandı altındaki durum açıklaması (bloke nedeni, onay bekleyen talep). */
function orderBanner(o: SalesOrderDetailDto): { variant: string; message: string; href?: string } | null {
  if (o.status === 'on_hold') return { variant: 'warning', message: o.holdReason || __('Sipariş kredi blokesinde.') }
  if (o.status === 'pending_approval')
    return {
      variant: 'info',
      message: __('Sipariş onay bekliyor. {approvalReason}', { approvalReason: o.approvalReason }).trim(),
      ...(o.approvalRequestId ? { href: `/base/approvals/${o.approvalRequestId}` } : {}),
    }
  return null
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
    return respond.view('sales::documents/index', {
      kind,
      title: k.plural,
      status,
      statusLabel: status ? (labels[status]?.text ?? status) : '',
      canCreate,
      canExport,
      ...pageGrid(grid, page, FIELDS, (d: QuotationDto | SalesOrderDto) => ({
        id: d.id,
        number: documentNo(d),
        customer: d.customerName || d.customerId,
        customerCode: d.customerCode,
        date: dmy(d.documentDate),
        extraDate: 'validUntil' in d ? dmy(d.validUntil) : dmy(d.requestedDate),
        total: `${trMoney(d.totals.total)} ${d.currencyCode}`,
        badge: labels[d.status] ?? { text: d.status, variant: 'neutral' },
      })),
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
  line?: { values: Values; failure: FormFailure }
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
  const variantName = new Map(lookups.variants.map((v) => [v.id, v.name]))
  const lines = (doc?.lines ?? []) as readonly SalesLineDto[]
  const optional = lines.filter((l) => l.isOptional)
  const order = doc && kind === 'order' ? (doc as SalesOrderDetailDto) : undefined
  const actions: Array<{ text: string; icon: string; form?: string; href?: string; variant?: string; group?: string }> =
    []
  if (doc && kind === 'quotation') {
    if (open && can['sales.quotation.send']) actions.push({ text: __('Gönder'), icon: 'ti ti-send', form: 'act-send' })
    if ((s === 'sent' || s === 'expired') && canUpdate) actions.push({ text: __('Revize et'), icon: 'ti ti-versions', form: 'act-revise' })
    if (open && can['sales.quotation.confirm']) {
      actions.push({ text: __('Siparişe çevir'), icon: 'ti ti-shopping-cart', form: 'act-confirm', variant: 'primary' })
      actions.push({ text: __('Kazanıldı'), icon: 'ti ti-circle-check', form: 'act-won' })
    }
    if (open && canUpdate) actions.push({ text: __('Kaybedildi'), icon: 'ti ti-circle-x', href: '#lost' })
  }
  if (doc && kind === 'order') {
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
    // Sevk emri stokta iptal edilmişse kalan miktar için yenisi açılır.
    if (can['sales.order.confirm'] && (await ctx.queries.ask(CanRequestOrderDelivery, { id: doc.id })))
      actions.push({ text: __('Sevk emri aç'), icon: 'ti ti-truck-delivery', form: 'act-deliver' })
    // Faturala (iş kuralı 8): finance kurulu değilse düğme gizlidir; açık taslak varsa ona gidilir.
    const invoicing = await ctx.queries.ask(GetOrderInvoicing, { id: doc.id })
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
      badge: doc ? (labels[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      customer,
      defaults: defaults ?? null,
      lines: lines.map((l) => ({
        ...l,
        name: l.variantId ? (variantName.get(l.variantId) ?? l.description) : l.description,
        qtyText: trQty(l.qty),
        priceText: trPrice(l.unitPrice),
        listText: l.listPrice ? trPrice(l.listPrice) : '',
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
      banner: order ? orderBanner(order) : null,
      credit:
        order && order.creditTotal
          ? {
              label: __('Kredi kontrolü'),
              value: `${trMoney(order.creditTotal)} TRY · ${CREDIT_RESULT[order.creditCheckResult] ?? order.creditCheckResult}`,
            }
          : null,
      optionalLines: optional.map((l) => ({ id: l.id, text: `${l.description} · ${trMoney(l.total)}` })),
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
  converted: 'Tekliften sipariş açıldı.',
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

export function update(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const v = headerValues(ctx)
    const version = Number(ctx.body.version)
    try {
      const input = { ...headerInput(kind, v), id: ctx.params.id!, version }
      if (kind === 'quotation') await ctx.commands.dispatch(UpdateQuotation, input)
      else await ctx.commands.dispatch(UpdateSalesOrder, input)
      return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: ctx.params.id! })}?saved=header`)
    } catch (error) {
      return form(kind, ctx, await load(kind, ctx), v, { failure: formFailure(error) }, 422)
    }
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

async function saveLines(kind: Kind, ctx: HttpRequestContext, doc: Detail, lines: SalesLineInput[]) {
  const input = { id: doc.id, version: doc.version, lines }
  if (kind === 'quotation') await ctx.commands.dispatch(SaveQuotationLines, input)
  else await ctx.commands.dispatch(SaveSalesOrderLines, input)
}

export function addLine(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await load(kind, ctx)
    const v: Values = {
      type: str(ctx.body.type) || 'product',
      variantId: str(ctx.body.variantId),
      description: str(ctx.body.description),
      qty: str(ctx.body.qty),
      uomCode: str(ctx.body.uomCode),
      unitPrice: str(ctx.body.unitPrice),
      discount1: str(ctx.body.discount1),
      discount2: str(ctx.body.discount2),
      discount3: str(ctx.body.discount3),
      isOptional: flag(ctx.body.isOptional) ? 'true' : '',
    }
    const line: Record<string, unknown> = { type: v.type }
    for (const key of [
      'variantId',
      'description',
      'qty',
      'uomCode',
      'unitPrice',
      'discount1',
      'discount2',
      'discount3',
    ])
      if (v[key]) line[key] = v[key]
    if (v.isOptional) line.isOptional = true
    const index = doc.lines.length
    try {
      await saveLines(kind, ctx, doc, [...doc.lines.map(asInput), line as SalesLineInput])
      return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: doc.id })}?saved=lines#lines`)
    } catch (error) {
      const failure = formFailure(error)
      // Yeni satırın hataları `lines.<sıra>.alan` yolunda gelir; formda alan adıyla gösterilir.
      const fields: Record<string, string> = {}
      for (const [path, message] of Object.entries(failure.fields)) {
        const m = /^lines\.(\d+)\.(.+)$/.exec(path)
        if (m && Number(m[1]) === index) fields[m[2]!] = message
        else if (m) fields._other = __('{value}. satır {value2}: {message}', { value: Number(m[1]) + 1, value2: m[2], message })
        else fields[path] = message
      }
      return form(kind, ctx, doc, valuesOf(doc), { line: { values: v, failure: { ...failure, fields } } }, 422)
    }
  }
}

export function removeLine(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await load(kind, ctx)
    try {
      await saveLines(kind, ctx, doc, doc.lines.filter((l) => l.id !== ctx.params.lineId).map(asInput))
      return respond.redirect(`${ctx.url(`${KINDS[kind].prefix}.show`, { id: doc.id })}?saved=lines#lines`)
    } catch (error) {
      return form(kind, ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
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
          })
          return respond.redirect(`${ctx.url('orders.show', { id: result.orderId })}?saved=converted`)
        } else if (action === 'proforma') return await proformaRedirect(kind, ctx, doc.id)
        else return back('')
      } else {
        if (action === 'confirm') await ctx.commands.dispatch(ConfirmSalesOrder, ref)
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
