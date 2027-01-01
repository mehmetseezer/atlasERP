/**
 * Satın alma siparişi ekranları (Modül Kitapçığı 15.7): liste, kayıt (kimlik bandı, Genel,
 * Satırlar, toplamlar, bağlam paneli) ve süreç düğmeleri.
 */
import { ConcurrencyError, __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AcknowledgePurchaseOrder,
  BillPurchaseOrder,
  CancelPurchaseOrder,
  ClosePurchaseOrder,
  ConfirmPurchaseOrder,
  CopyPurchaseOrder,
  CreatePurchaseOrder,
  DeletePurchaseOrder,
  EmailPurchaseOrder,
  ExportPurchaseOrders,
  GetPurchaseLineInsights,
  GetPurchaseLookups,
  GetPurchaseOrder,
  GetPurchaseOrderBilling,
  GetPurchaseOrderDocuments,
  GetPurchaseOrderEmailDraft,
  GetPurchaseOrderPdf,
  GetPurchaseSettings,
  GetSupplierCard,
  GetSupplierDefaults,
  ListSupplierPrices,
  MarkPurchaseOrderSent,
  RecordManualReceipt,
  RequestOrderReceipt,
  SavePurchaseOrderLines,
  UpdatePurchaseOrder,
  PurchaseOrderPanel,
  PagePurchaseOrders,
  type PurchaseLineInsightDto,
  type PurchaseOrderDetailDto,
  type PurchaseOrderDocumentsDto,
  type PurchaseOrderInput,
  type PurchaseOrderLineDto,
  type SupplierCardDto,
  type SupplierDefaultsDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, rateLabel, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'
import { editedLines, inputNumber, newLine } from '../line-form.ts'
import { PRICE_RISE_PERCENT } from '../../../application/progress.ts'
import { openReceipt, orderDue, orderSteps, orderTodos } from '../signals.ts'

export const ORDER_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  confirmed: { text: 'Onaylı', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const RECEIPT_LEVEL: Record<string, { text: string; variant: string }> = translated({
  none: { text: 'Gelmedi', variant: 'neutral' },
  partial: { text: 'Kısmen', variant: 'warning' },
  full: { text: 'Geldi', variant: 'success' },
})
const BILL_LEVEL: Record<string, { text: string; variant: string }> = translated({
  none: { text: 'Faturalanmadı', variant: 'neutral' },
  partial: { text: 'Kısmen', variant: 'warning' },
  full: { text: 'Faturalandı', variant: 'success' },
})
const TRANSFER_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  waiting: { text: 'Bekliyor', variant: 'info' },
  ready: { text: 'Kabule hazır', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const BILL_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const RETURN_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  confirmed: { text: 'Onaylı', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
/** Durum olmayan liste görünümleri: iş kuyrukları */
const WORK_VIEWS: Record<string, string> = translated({ to_send: 'Tedarikçiye gönderilecek', unacknowledged: 'Teyit bekleyen', to_receive: 'Mal bekleyen', late: 'Teslimi geciken' })
const SOURCE_TYPE: Record<string, string> = translated({
  'stock.receipt': 'Stok mal kabulü',
  'purchase.manual': 'Elle kabul',
  'purchase.non-stock': 'Stoksuz satır',
  'finance.invoice': 'Satıcı faturası',
})
export const billUrl = (id: string) => `/finance/bills/${id}`
const PRICE_SOURCE: Record<string, string> = translated({
  manual: 'Elle girildi',
  supplier_price: 'Tedarikçi fiyatı',
  agreement: 'Çerçeve sözleşme',
  last_purchase: 'Son alış fiyatı',
})

// --- Liste -------------------------------------------------------------------------------------

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'supplier', label: 'Tedarikçi' },
  { value: 'supplierCode', label: 'Tedarikçi kodu' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = typeof ctx.query.status === 'string' && (ORDER_STATUS[ctx.query.status] || WORK_VIEWS[ctx.query.status]) ? ctx.query.status : ''
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, canCreate, canExport] = await Promise.all([
    ctx.queries.ask(PagePurchaseOrders, { ...(status ? { status } : {}), grid }),
    ctx.can('purchase.order.create'),
    ctx.can('purchase.order.export'),
  ])
  return respond.view('purchase::orders/index', {
    status,
    statusLabel: status ? (WORK_VIEWS[status] ?? ORDER_STATUS[status]!.text) : '',
    canCreate,
    canExport,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      number: d.number,
      supplier: d.supplierName || d.supplierId,
      supplierCode: d.supplierCode,
      date: dmy(d.orderDate),
      expected: dmy(orderDue(d)),
      late: d.isLate,
      // Tedarikçiyle yazışma, kabul ve fatura yalnızca onaylanan siparişte anlamlıdır.
      supplierState: d.status !== 'confirmed' || d.receiptStatus !== 'none' ? null : d.acknowledgedAt ? { text: __('Teyit etti'), variant: 'success' } : d.sentAt ? { text: __('Teyit bekliyor'), variant: 'info' } : { text: __('Gönderilmedi'), variant: 'warning' },
      total: `${trMoney(d.totals.total)} ${d.currencyCode}`,
      receipt: d.status === 'confirmed' || d.status === 'done' ? RECEIPT_LEVEL[d.receiptStatus] : null,
      bill: d.status === 'confirmed' || d.status === 'done' ? BILL_LEVEL[d.billStatus] : null,
      badge: ORDER_STATUS[d.status] ?? { text: d.status, variant: 'neutral' },
    })),
    workViews: Object.entries(WORK_VIEWS).map(([value, text]) => ({ value, text, href: `${ctx.url('orders.index')}?status=${value}` })),
    statusFilters: Object.entries(ORDER_STATUS).map(([value, l]) => ({
      value,
      text: l.text,
      href: `${ctx.url('orders.index')}?status=${value}`,
    })),
    links: {
      create: ctx.url('orders.new'),
      all: ctx.url('orders.index'),
      export: `${ctx.url('orders.export')}${status ? `?status=${status}` : ''}`,
      show: (id: string) => ctx.url('orders.show', { id }),
    },
  })
}

export async function exportOrders(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = typeof ctx.query.status === 'string' && /^[a-z_]{1,20}$/.test(ctx.query.status) ? ctx.query.status : ''
  const data = await ctx.queries.ask(ExportPurchaseOrders, status ? { status } : {})
  const csv = toCsv(
    data.columns.map((c) => c.label),
    data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
  )
  const today = localDate(new Date())
  return {
    kind: 'download',
    filename: `satin-alma-siparisleri-${today}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
  }
}

// --- Kayıt -------------------------------------------------------------------------------------

type Values = Record<string, string>
const HEADER_KEYS = [
  'supplierId',
  'contactPersonId',
  'orderDate',
  'expectedDate',
  'currencyCode',
  'paymentTermId',
  'incoterm',
  'warehouseId',
  'buyerUserId',
  'supplierRef',
  'billPolicy',
  'notesSupplier',
  'notesInternal',
] as const

const headerValues = (ctx: HttpRequestContext): Values =>
  Object.fromEntries(HEADER_KEYS.map((key) => [key, str(ctx.body[key])]))

/** Boş alanlar gönderilmez: komut varsayılanı tedarikçi kartından ve ayarlardan alır. */
const headerInput = (v: Values) => {
  const out: Record<string, string> = { supplierId: v.supplierId ?? '' }
  for (const key of HEADER_KEYS) if (key !== 'supplierId' && v[key]) out[key] = v[key]
  return out as unknown as PurchaseOrderInput
}

const valuesOf = (d: PurchaseOrderDetailDto): Values => ({
  supplierId: d.supplierId,
  contactPersonId: d.contactPersonId ?? '',
  orderDate: d.orderDate,
  expectedDate: d.expectedDate,
  currencyCode: d.currencyCode,
  paymentTermId: d.paymentTermId ?? '',
  incoterm: d.incoterm ?? '',
  warehouseId: d.warehouseId ?? '',
  buyerUserId: d.buyerUserId ?? '',
  supplierRef: d.supplierRef,
  billPolicy: d.billPolicy,
  notesSupplier: d.notesSupplier,
  notesInternal: d.notesInternal,
})

interface FormExtra {
  failure?: FormFailure
  /** Satır bölümünün gönderilen değerleri ve hataları */
  line?: { values: Values; edits: Values; failure: FormFailure; errors: Record<string, string> }
  mail?: { values: Values; failure: FormFailure }
  ack?: { values: Values; failure: FormFailure }
  saved?: string
}

/** Siparişten doğan belgeler, tarih sırasıyla */
function documentRows(ctx: HttpRequestContext, d: PurchaseOrderDocumentsDto | null, today: string) {
  const rows = [
    ...(d?.receipts ?? []).map((t) => ({ at: t.doneDate || t.scheduledDate, kind: t.isReturn ? __('İade çıkışı') : __('Mal kabul emri'), number: t.number || __('Taslak'), href: `/stock/transfers/${t.id}`, amount: '', residual: '', badge: TRANSFER_STATUS[t.status] ?? { text: t.status, variant: 'neutral' } })),
    ...(d?.bills ?? []).map((b) => {
      const open = Number(b.residual) > 0
      const paid = open
        ? b.dueDate < today
          ? { text: __('Vadesi geçti'), variant: 'danger' }
          : { text: __('Vade {date}', { date: dmy(b.dueDate) }), variant: 'info' }
        : { text: b.isReturn ? __('Kapandı') : __('Ödendi'), variant: 'success' }
      return { at: b.date, kind: b.isReturn ? __('İade faturası') : __('Alış faturası'), number: b.number || __('Taslak'), href: billUrl(b.id), amount: `${trMoney(b.payable)} ${b.currencyCode}`, residual: open ? `${trMoney(b.residual)} ${b.currencyCode}` : '', badge: BILL_STATUS[b.status] ?? paid }
    }),
    ...(d?.returns ?? []).map((x) => ({ at: x.date, kind: __('İade'), number: x.number, href: ctx.url('returns.show', { id: x.id }), amount: '', residual: '', badge: RETURN_STATUS[x.status] ?? { text: x.status, variant: 'neutral' } })),
  ]
  return rows.sort((a, b) => a.at.localeCompare(b.at)).map((x) => ({ ...x, date: dmy(x.at) }))
}

/** Tedarikçi kutusu: satın almacının karar verirken baktıkları (tutarlar TRY) */
function supplierBox(ctx: HttpRequestContext, card: SupplierCardDto | null) {
  if (!card) return null
  const payable = Number(card.payable ?? 0)
  return {
    href: `/contacts/partners/${card.supplierId}`,
    items: [
      { label: __('Risk durumu'), value: card.riskStatus === 'blocked' ? __('Bloke') : card.riskStatus === 'watch' ? __('İzlemede') : __('Normal'), tone: card.riskStatus === 'blocked' ? 'danger' : card.riskStatus === 'watch' ? 'warning' : undefined },
      ...(card.payable === null ? [] : [payable < 0 ? { label: __('Tedarikçiden alacak'), value: trMoney(card.payable.replace('-', '')) } : { label: __('Tedarikçiye borç'), value: trMoney(card.payable) }]),
      ...(Number(card.overdue ?? 0) > 0 ? [{ label: __('Vadesi geçen borç'), value: trMoney(card.overdue!), tone: 'danger' }] : []),
      { label: __('Öbür açık siparişler'), value: card.openOrderCount ? __('{amount} ({count} sipariş)', { amount: trMoney(card.openOrders), count: card.openOrderCount }) : '–' },
      ...(card.lateOrderCount ? [{ label: __('Geciken siparişi'), value: String(card.lateOrderCount), tone: 'danger' }] : []),
      ...(card.onTimeRate ? [{ label: __('Zamanında teslim'), value: `%${trQty(card.onTimeRate)}`, tone: Number(card.onTimeRate) < 80 ? 'warning' : undefined }] : []),
      ...(Number(card.returnRate ?? 0) > 0 ? [{ label: __('İade oranı'), value: `%${trQty(card.returnRate!)}` }] : []),
    ],
    recent: card.recentOrders.map((o) => ({ href: ctx.url('orders.show', { id: o.id }), number: o.number, date: dmy(o.date), total: `${trMoney(o.total)} ${o.currencyCode}` })),
  }
}

/** Satırın altında gösterilen stok, son alış ve daha ucuz tedarikçi */
function insightText(i: PurchaseLineInsightDto | undefined) {
  if (!i) return null
  const change = i.last?.changePercent ?? 0
  return {
    stock: [
      i.available === null ? '' : __('Stokta {qty}', { qty: trQty(i.available) }),
      i.incoming !== null && Number(i.incoming) > 0 ? __('yolda {qty}', { qty: trQty(i.incoming) }) : '',
    ]
      .filter(Boolean)
      .join(', '),
    last: i.last ? __('Son alış {price}', { price: trPrice(i.last.unitPrice) }) : '',
    change: change ? `${change > 0 ? '+' : '−'}%${trQty(String(Math.abs(change)))}` : '',
    risen: change >= PRICE_RISE_PERCENT,
    lastHint: i.last ? __('{number}, {date}, {supplier}; iskonto düşülmüş birim fiyat', { number: i.last.number, date: dmy(i.last.date), supplier: i.last.supplierName }) : '',
    cheaper: i.cheaper
      ? `${__('{supplier} daha ucuz: {price} {currency}', { supplier: i.cheaper.supplierName, price: trPrice(i.cheaper.unitPrice), currency: i.cheaper.currencyCode })}${i.cheaper.leadDays === null ? '' : __(', {days} günde', { days: i.cheaper.leadDays })}`
      : '',
  }
}

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetPurchaseOrder, { id: ctx.params.id! })

async function form(
  ctx: HttpRequestContext,
  doc: PurchaseOrderDetailDto | undefined,
  values: Values,
  extra: FormExtra,
  status?: number
): Promise<HttpResponse> {
  const [lookups, canCreate, canUpdate, canDelete, canConfirm, canCancel, canClose, canPrices, canReceive, canReturn] =
    await Promise.all([
      ctx.queries.ask(GetPurchaseLookups, {}),
      ctx.can('purchase.order.create'),
      ctx.can('purchase.order.update'),
      ctx.can('purchase.order.delete'),
      ctx.can('purchase.order.confirm'),
      ctx.can('purchase.order.cancel'),
      ctx.can('purchase.order.close'),
      ctx.can('purchase.supplier-price.read'),
      ctx.can('purchase.order.receive'),
      ctx.can('purchase.return.create'),
    ])
  let defaults: SupplierDefaultsDto | undefined
  if (doc) {
    try {
      defaults = await ctx.queries.ask(GetSupplierDefaults, { supplierId: doc.supplierId })
    } catch {
      defaults = undefined
    }
  }
  // Bağlam paneli: bu tedarikçinin son alış fiyatları (tedarikçi fiyat listesi).
  const prices =
    doc && canPrices ? (await ctx.queries.ask(ListSupplierPrices, { supplierId: doc.supplierId })).slice(0, 6) : []
  const s = doc?.status ?? 'draft'
  const open = s === 'draft'
  const editable = (doc ? canUpdate : canCreate) && open
  const approved = s === 'confirmed' || s === 'done'
  const today = localDate(new Date())
  const [card, insights, documents, billing, settings, canWrite] = await Promise.all([
    doc ? ctx.queries.ask(GetSupplierCard, { supplierId: doc.supplierId, excludeOrderId: doc.id }).catch(() => null) : null,
    doc && open && doc.lines.length ? ctx.queries.ask(GetPurchaseLineInsights, { id: doc.id }) : ([] as PurchaseLineInsightDto[]),
    doc && !open ? ctx.queries.ask(GetPurchaseOrderDocuments, { id: doc.id }) : null,
    doc ? ctx.queries.ask(GetPurchaseOrderBilling, { id: doc.id }) : null,
    ctx.queries.ask(GetPurchaseSettings, {}).catch(() => null),
    ctx.can('purchase.order.write-message'),
  ])
  const email = doc && approved && doc.lines.length && canWrite ? await ctx.queries.ask(GetPurchaseOrderEmailDraft, { id: doc.id }) : null
  // Emir onayda açılmadıysa ya da stokta iptal edildiyse; açık emir varken stok yenisini açmaz.
  const canRequestReceipt = s === 'confirmed' && canReceive && lookups.stockInstalled && doc?.receiptStatus !== 'full' && !openReceipt(documents)
  const acknowledgeable = s === 'confirmed' && canUpdate && doc?.receiptStatus !== 'full'
  const actions: Array<{ text: string; icon: string; form?: string; href?: string; group?: string }> = []
  if (doc) {
    if (s === 'draft' && canConfirm)
      actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-confirm', group: __('Onay') })
    if (acknowledgeable && !doc.sentAt) actions.push({ text: __('İletildi işaretle'), icon: 'ti ti-send', form: 'act-sent' })
    if (acknowledgeable) actions.push({ text: __('Teyit ve teslim günü'), icon: 'ti ti-calendar-event', href: '#acknowledge' })
    if (s === 'confirmed' && canClose) actions.push({ text: __('Kapat'), icon: 'ti ti-lock', form: 'act-close' })
    if (['draft', 'pending_approval', 'confirmed'].includes(s) && canCancel)
      actions.push({ text: __('İptal et'), icon: 'ti ti-ban', href: '#cancel' })
    if (s === 'confirmed' && canReceive && !lookups.stockInstalled)
      actions.push({ text: __('Mal kabulü işle'), icon: 'ti ti-package', href: '#receive' })
    if (canRequestReceipt)
      actions.push({ text: __('Mal kabul emri aç'), icon: 'ti ti-package', form: 'act-request-receipt' })
    // Alış faturası (iş kuralı 6): finance kurulu değilse düğme gizlidir; açık taslak varsa ona gidilir.
    if (billing?.openBillId)
      actions.push({ text: __('Taslak faturayı aç'), icon: 'ti ti-file-invoice', href: billUrl(billing.openBillId) })
    else if (billing?.canBill) actions.push({ text: __('Alış faturası aç'), icon: 'ti ti-file-invoice', form: 'act-bill' })
    const returnable = doc.lines.some((l) => Number(l.qtyReceived) > Number(l.qtyReturned))
    if ((s === 'confirmed' || s === 'done') && returnable && canReturn)
      actions.push({
        text: __('İade oluştur'),
        icon: 'ti ti-arrow-back-up',
        href: `${ctx.url('returns.new')}?orderId=${doc.id}`,
      })
    if (canCreate && doc.lines.length) actions.push({ text: __('Kopyala'), icon: 'ti ti-copy', form: 'act-copy' })
    if (doc.lines.length && s !== 'cancelled') actions.push({ text: 'PDF', icon: 'ti ti-file-type-pdf', href: ctx.url('orders.pdf', { id: doc.id }), group: __('Çıktı') })
    if (email) actions.push({ text: __('E-posta ile gönder'), icon: 'ti ti-mail-forward', href: '#email', group: __('Çıktı') })
  }
  const context = doc && billing ? { order: doc, card, insights, documents, billing, canRequestReceipt, canEmail: !!email?.canSend, ackDays: settings?.ackDays ?? 0, can: { 'purchase.order.confirm': !!canConfirm, 'purchase.order.update': !!canUpdate } } : undefined
  // Konunun düğmesi sayfadaki süreç formunu gönderir; formu yoksa düğme de yoktur.
  const forms = new Set(actions.map((a) => a.form))
  const insight = new Map(insights.map((i) => [i.lineId, i]))
  const deletable = !!doc && canDelete && (s === 'draft' || (s === 'cancelled' && !doc.confirmedAt))
  const supplier = lookups.suppliers.find((c) => c.id === (doc?.supplierId ?? values.supplierId))
  const unitName = new Map(lookups.units.map((u) => [u.code, u.name]))
  const variantName = new Map(lookups.variants.map((v) => [v.id, v.name]))
  const lines = (doc?.lines ?? []) as readonly PurchaseOrderLineDto[]
  const tracked = !!doc && (s === 'confirmed' || s === 'done')
  const panels = doc ? await ctx.panels(PurchaseOrderPanel, { orderId: doc.id, supplierId: doc.supplierId, status: doc.status }) : []
  return respond.view(
    'purchase::orders/form',
    {
      panels,
      doc: doc ?? null,
      values,
      editable,
      locked: !editable,
      ...extra,
      deletable,
      actions,
      steps: context ? orderSteps(context) : [],
      todos: (context ? orderTodos(context) : []).map((t) => (t.action?.form && !forms.has(t.action.form) ? { ...t, action: null } : t)),
      documents: documentRows(ctx, documents, today),
      supplierBox: supplierBox(ctx, card),
      email: email ? { ...email, ...extra.mail?.values, failure: extra.mail?.failure, again: !!doc?.sentAt, sentTo: doc?.sentTo ?? '' } : null,
      acknowledge: acknowledgeable && doc ? { date: extra.ack?.values.date ?? (orderDue(doc) >= today ? orderDue(doc) : ''), supplierRef: extra.ack?.values.supplierRef ?? doc.supplierRef, note: extra.ack?.values.note ?? '', failure: extra.ack?.failure, min: today, open: !!extra.ack || doc.isLate || !!doc.sentAt } : null,
      badge: doc ? (ORDER_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      supplier,
      defaults: defaults ?? null,
      prices: prices.map((p) => ({
        label: `${p.variantCode} · ${p.variantName}`,
        value: `${trPrice(p.unitPrice)} ${p.currencyCode}${p.minQty !== '0' ? ` (≥ ${trQty(p.minQty)})` : ''}`,
      })),
      tracked,
      hasReturns: (doc?.lines ?? []).some((l) => Number(l.qtyReturned) > 0),
      moves: (doc?.moves ?? []).map((m) => ({
        ...m,
        kindText: m.kind === 'receipt' ? __('Mal kabul') : __('Fatura'),
        sourceText: SOURCE_TYPE[m.sourceType] ?? m.sourceType,
        qtyText: trQty(m.qty),
        line: lines.find((l) => l.id === m.lineId)?.sequence ?? '',
        at: dmy(m.at),
      })),
      receivable:
        s === 'confirmed' && canReceive && !lookups.stockInstalled
          ? lines
              .filter((l) => Number(l.qtyReceived) < Number(l.qtyOrdered))
              .map((l) => ({
                id: l.id,
                name: l.description,
                code: l.variantCode,
                left: trQty(String(Math.round((Number(l.qtyOrdered) - Number(l.qtyReceived)) * 1000) / 1000)),
              }))
          : [],
      banner:
        doc?.status === 'cancelled' && doc.cancelReason
            ? {
              variant: doc.sentAt ? 'warning' : 'neutral',
              message: [__('İptal gerekçesi: {cancelReason}', { cancelReason: doc.cancelReason }), doc.sentAt ? __('Sipariş tedarikçiye iletilmişti; iptali tedarikçiye de bildirin.') : ''].filter(Boolean).join(' '),
            }
            : null,
      lines: lines.map((l) => ({
        ...l,
        name: variantName.get(l.variantId) ?? l.description,
        qtyText: trQty(l.qtyOrdered),
        priceText: trPrice(l.unitPrice),
        sourceText: PRICE_SOURCE[l.priceSource] ?? l.priceSource,
        unitName: unitName.get(l.uomCode) ?? l.uomCode,
        edit: {
          qty: extra.line?.edits[`qty_${l.id}`] ?? inputNumber(l.qtyOrdered),
          price: extra.line?.edits[`price_${l.id}`] ?? inputNumber(l.unitPrice, 2),
          discount: extra.line?.edits[`discount_${l.id}`] ?? (Number(l.discount) > 0 ? inputNumber(l.discount) : ''),
        },
        info: insightText(insight.get(l.id)),
        discountText: Number(l.discount) > 0 ? `%${trQty(l.discount)}` : '',
        taxText: rateLabel(l.taxRate),
        subtotalText: trMoney(l.subtotal),
        received: trQty(l.qtyReceived),
        returned: trQty(l.qtyReturned),
        billed: trQty(l.qtyBilled),
        expected: dmy(l.expectedDate),
      })),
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
        date: dmy(doc?.orderDate),
        expected: dmy(doc?.expectedDate),
        promised: dmy(doc?.promisedDate),
        receipt: doc ? (RECEIPT_LEVEL[doc.receiptStatus]?.text ?? '') : '',
        bill: doc ? (BILL_LEVEL[doc.billStatus]?.text ?? '') : '',
        buyer: lookups.users.find((u) => u.id === doc?.buyerUserId)?.name ?? '',
      },
      options: {
        suppliers: lookups.suppliers.map((c) => ({ value: c.id, label: c.name, sublabel: c.code })),
        variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        paymentTerms: lookups.paymentTerms.map((t) => ({ value: t.id, label: t.name })),
        incoterms: lookups.incoterms.map((t) => ({ value: t.code, label: `${t.code} · ${t.name}` })),
        users: lookups.users.map((u) => ({ value: u.id, label: u.name })),
        units: lookups.units.map((u) => ({ value: u.code, label: u.name, sublabel: u.code })),
        withholdings: lookups.withholdings.map((w) => ({ value: w.code, label: `${w.code} · ${w.name}` })),
        warehouses: lookups.warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        people: (defaults?.people ?? []).map((p) => ({ value: p.id, label: p.name })),
        policies: [
          { value: 'received', label: __('Kabul edilen miktar') },
          { value: 'ordered', label: __('Sipariş miktarı (hizmet)') },
        ],
      },
      links: {
        index: ctx.url('orders.index'),
        action: doc ? ctx.url('orders.update', { id: doc.id }) : ctx.url('orders.store'),
        lines: doc ? ctx.url('orders.lines.store', { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? ctx.url('orders.lines.remove', { id: doc.id, lineId }) : ''),
        act: (action: string) => (doc ? ctx.url('orders.act', { id: doc.id, action }) : ''),
        remove: doc ? ctx.url('orders.delete', { id: doc.id }) : '',
      },
    },
    status
  )
}

export const create = (ctx: HttpRequestContext) =>
  form(ctx, undefined, { supplierId: typeof ctx.query.supplier === 'string' ? ctx.query.supplier : '' }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = headerValues(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreatePurchaseOrder, headerInput(v))
    return respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  receive: 'Mal kabulü işlendi.',
  'request-receipt': 'Bekleyen miktarın mal kabul emri depoda açık. Mal gelince stok ekranından kabul edilir.',
  created: 'Sipariş açıldı. Şimdi satırları ekleyin.',
  header: 'Sipariş kaydedildi.',
  lines: 'Satırlar güncellendi; tutarlar yeniden hesaplandı.',
  close: 'Sipariş kapatıldı.',
  cancel: 'Sipariş iptal edildi.',
  sent: 'Sipariş tedarikçiye iletildi olarak işaretlendi.',
  acknowledge: 'Tedarikçinin teyidi kaydedildi; açık mal kabul emri de bu güne alındı.',
  email: 'E-posta gönderim kuyruğuna alındı. Durumunu Yazışma sekmesinde görebilirsiniz.',
  pool: 'Talepler taslak siparişe dönüştü. Fiyatları kontrol edip onaylayın.',
  copied: 'Kopya bugünün fiyatlarıyla taslak olarak açıldı.',
  partial: 'Kopya bugünün fiyatlarıyla açıldı. Artık satın alınmayan ürünler alınmadı; adları Etkinlik sekmesinde.',
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  // Onayda başarı mesajı gösterilmez: durum bandı nedenini söyler.
  const saved = key === 'confirm' ? (doc.status === 'confirmed' ? __('Sipariş onaylandı.') : '') : (SAVED[key] ?? '')
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

/**
 * Başlık ve satırlar tek formdur: hangi düğmeye basılırsa basılsın ekrandaki değişikliklerin tamamı kaydedilir. Yalnızca
 * değişen bölüm gönderilir; satır kaydı başlıktan sonraki sürümle yapılır.
 */
async function saveAll(ctx: HttpRequestContext, options: { readonly header: boolean; readonly remove?: string }): Promise<HttpResponse> {
  let doc = await load(ctx)
  let body = ctx.body
  let remove = options.remove
  const back = (saved: string, anchor = '') => respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=${saved}${anchor}`)
  const v = headerValues(ctx)
  const current = valuesOf(doc)
  // Satırlar her kayıtta yeniden yazılır: eski sayfadaki satır alanları artık hiçbir satırla eşleşmez.
  const version = Number(ctx.body.version)
  if (version && version !== doc.version) return form(ctx, doc, current, { failure: formFailure(new ConcurrencyError('')) }, 422)
  const headerChanged = options.header || ('supplierId' in ctx.body && Object.keys(v).some((key) => key in ctx.body && v[key] !== current[key]))
  if (headerChanged) {
    try {
      await ctx.commands.dispatch(UpdatePurchaseOrder, { ...headerInput(v), id: doc.id, version: version || doc.version })
    } catch (error) {
      // Satırlarda ve yeni satırda yazılanlar da geri gösterilir.
      const line = { values: newLine(ctx.body)?.values ?? {}, edits: editedLines(doc.lines, ctx.body).values, failure: { message: '', fields: {} }, errors: {} }
      return form(ctx, doc, v, { failure: formFailure(error), line }, 422)
    }
    const before = doc.lines
    doc = await load(ctx)
    // Başlık kaydı satırları yeni kimlikle yazabilir; ekrandaki alanlar aynı sıradaki satıra taşınır.
    const moved = new Map(before.map((l, i) => [l.id, doc.lines[i]?.id ?? l.id]))
    body = Object.fromEntries(Object.entries(ctx.body).map(([key, value]) => [key.replace(/_([^_]+)$/, (all, id: string) => (moved.has(id) ? `_${moved.get(id)}` : all)), value]))
    remove = remove && moved.get(remove)
  }
  const edits = editedLines(doc.lines, body)
  const extra = newLine(ctx.body)
  const kept = edits.lines.filter((_, i) => doc.lines[i]!.id !== remove)
  if (!extra && !remove && !edits.changed) return back(headerChanged ? 'header' : 'lines', headerChanged ? '' : '#lines')
  try {
    await ctx.commands.dispatch(SavePurchaseOrderLines, { id: doc.id, version: doc.version, lines: [...kept, ...(extra ? [extra.input] : [])] })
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
      else if (m) fields[m[2] === 'expectedDate' ? 'lineExpectedDate' : m[2]!] = message
      else fields[path] = message
    }
    return form(ctx, doc, valuesOf(doc), { line: { values: extra?.values ?? {}, edits: edits.values, failure: { ...failure, fields }, errors } }, 422)
  }
}

export const update = (ctx: HttpRequestContext) => saveAll(ctx, { header: true })
export const addLine = (ctx: HttpRequestContext) => saveAll(ctx, { header: false })
export const removeLine = (ctx: HttpRequestContext) => saveAll(ctx, { header: false, remove: ctx.params.lineId! })

export async function pdf(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { filename, data } = await ctx.queries.ask(GetPurchaseOrderPdf, { id: ctx.params.id! })
  return { kind: 'download', filename, contentType: 'application/pdf', body: data }
}

/** Süreç düğmeleri: onayla, kapat, iptal et. */
export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  const back = (saved: string) => respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=${saved}`)
  if (action === 'email') {
    const values = { recipient: str(ctx.body.recipient), subject: str(ctx.body.subject), body: str(ctx.body.body) }
    try {
      await ctx.commands.dispatch(EmailPurchaseOrder, { ...ref, ...values })
      return back('email')
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { mail: { values, failure: formFailure(error) } }, 422)
    }
  }
  if (action === 'acknowledge') {
    const values = { date: str(ctx.body.date), supplierRef: str(ctx.body.supplierRef).trim(), note: str(ctx.body.note).trim() }
    try {
      await ctx.commands.dispatch(AcknowledgePurchaseOrder, { ...ref, ...Object.fromEntries(Object.entries(values).filter(([, x]) => x)) })
      return back('acknowledge')
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { ack: { values, failure: formFailure(error) } }, 422)
    }
  }
  try {
    if (action === 'sent') await ctx.commands.dispatch(MarkPurchaseOrderSent, ref)
    else if (action === 'copy') {
      const copied = await ctx.commands.dispatch(CopyPurchaseOrder, { id: doc.id })
      return respond.redirect(`${ctx.url('orders.show', { id: copied.id })}?saved=${copied.skipped.length ? 'partial' : 'copied'}`)
    } else if (action === 'confirm') await ctx.commands.dispatch(ConfirmPurchaseOrder, ref)
    else if (action === 'close') await ctx.commands.dispatch(ClosePurchaseOrder, ref)
    else if (action === 'bill')
      return respond.redirect(billUrl((await ctx.commands.dispatch(BillPurchaseOrder, ref)).invoiceId))
    else if (action === 'request-receipt') {
      const { transferNo } = await ctx.commands.dispatch(RequestOrderReceipt, ref)
      return back(transferNo ? 'request-receipt' : 'receive')
    } else if (action === 'receive') {
      const lines = doc.lines
        .map((l) => ({ lineId: l.id, qty: str(ctx.body[`qty_${l.id}`]).replace(',', '.') }))
        .filter((l) => /[1-9]/.test(l.qty))
      await ctx.commands.dispatch(RecordManualReceipt, {
        ...ref,
        lines,
        ...(str(ctx.body.date) ? { date: str(ctx.body.date) } : {}),
        ...(str(ctx.body.documentNo) ? { documentNo: str(ctx.body.documentNo) } : {}),
      })
    } else if (action === 'cancel')
      await ctx.commands.dispatch(CancelPurchaseOrder, {
        ...ref,
        reason: str(ctx.body.reason),
      })
    else return back('')
    return back(action)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  return respond.view('purchase::orders/delete', {
    doc,
    title: __('{number} silinsin mi?', { number: doc.number }),
    links: { show: ctx.url('orders.show', { id: doc.id }), destroy: ctx.url('orders.destroy', { id: doc.id }) },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePurchaseOrder, { id: ctx.params.id! })
    return respond.redirect(ctx.url('orders.index'))
  } catch (error) {
    const doc = await load(ctx)
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}
