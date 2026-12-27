/**
 * Satın alma siparişi ekranları (Modül Kitapçığı 15.7): liste, kayıt (kimlik bandı, Genel,
 * Satırlar, toplamlar, bağlam paneli) ve süreç düğmeleri.
 */
import { __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  BillPurchaseOrder,
  CancelPurchaseOrder,
  ClosePurchaseOrder,
  ConfirmPurchaseOrder,
  CreatePurchaseOrder,
  DeletePurchaseOrder,
  ExportPurchaseOrders,
  GetPurchaseLookups,
  GetPurchaseOrder,
  GetPurchaseOrderBilling,
  GetSupplierDefaults,
  ListSupplierPrices,
  RecordManualReceipt,
  RequestOrderReceipt,
  SavePurchaseOrderLines,
  UpdatePurchaseOrder,
  PurchaseOrderPanel,
  PagePurchaseOrders,
  type PurchaseOrderDetailDto,
  type PurchaseOrderInput,
  type PurchaseOrderLineDto,
  type PurchaseOrderLineInput,
  type SupplierDefaultsDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, rateLabel, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'

export const ORDER_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  confirmed: { text: 'Onaylı', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const LEVEL: Record<string, string> = translated({ none: 'Yok', partial: 'Kısmi', full: 'Tamamı' })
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
  const status = typeof ctx.query.status === 'string' && ORDER_STATUS[ctx.query.status] ? ctx.query.status : ''
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, canCreate, canExport] = await Promise.all([
    ctx.queries.ask(PagePurchaseOrders, { ...(status ? { status } : {}), grid }),
    ctx.can('purchase.order.create'),
    ctx.can('purchase.order.export'),
  ])
  return respond.view('purchase::orders/index', {
    status,
    statusLabel: status ? ORDER_STATUS[status]!.text : '',
    canCreate,
    canExport,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      number: d.number,
      supplier: d.supplierName || d.supplierId,
      supplierCode: d.supplierCode,
      date: dmy(d.orderDate),
      expected: dmy(d.expectedDate),
      total: `${trMoney(d.totals.total)} ${d.currencyCode}`,
      receipt: LEVEL[d.receiptStatus] ?? d.receiptStatus,
      bill: LEVEL[d.billStatus] ?? d.billStatus,
      badge: ORDER_STATUS[d.status] ?? { text: d.status, variant: 'neutral' },
    })),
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
  line?: { values: Values; failure: FormFailure }
  saved?: string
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
  const actions: Array<{ text: string; icon: string; form?: string; href?: string; group?: string }> = []
  if (doc) {
    if (s === 'draft' && canConfirm)
      actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-confirm', group: __('Onay') })
    if (s === 'confirmed' && canClose) actions.push({ text: __('Kapat'), icon: 'ti ti-lock', form: 'act-close' })
    if (['draft', 'pending_approval', 'confirmed'].includes(s) && canCancel)
      actions.push({ text: __('İptal et'), icon: 'ti ti-ban', href: '#cancel' })
    if (s === 'confirmed' && canReceive && !lookups.stockInstalled)
      actions.push({ text: __('Mal kabulü işle'), icon: 'ti ti-package', href: '#receive' })
    // Emir onayda açılmadıysa ya da stokta iptal edildiyse; açık emir varken stok yenisini açmaz.
    if (s === 'confirmed' && canReceive && lookups.stockInstalled && doc.receiptStatus !== 'full')
      actions.push({ text: __('Mal kabul emri aç'), icon: 'ti ti-package', form: 'act-request-receipt' })
    // Alış faturası (iş kuralı 6): finance kurulu değilse düğme gizlidir; açık taslak varsa ona gidilir.
    const billing = await ctx.queries.ask(GetPurchaseOrderBilling, { id: doc.id })
    if (billing.openBillId)
      actions.push({ text: __('Taslak faturayı aç'), icon: 'ti ti-file-invoice', href: billUrl(billing.openBillId) })
    else if (billing.canBill) actions.push({ text: __('Alış faturası aç'), icon: 'ti ti-file-invoice', form: 'act-bill' })
    const returnable = doc.lines.some((l) => Number(l.qtyReceived) > Number(l.qtyReturned))
    if ((s === 'confirmed' || s === 'done') && returnable && canReturn)
      actions.push({
        text: __('İade oluştur'),
        icon: 'ti ti-arrow-back-up',
        href: `${ctx.url('returns.new')}?orderId=${doc.id}`,
      })
  }
  const deletable = !!doc && canDelete && (s === 'draft' || (s === 'cancelled' && !doc.confirmedAt))
  const supplier = lookups.suppliers.find((c) => c.id === (doc?.supplierId ?? values.supplierId))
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
      badge: doc ? (ORDER_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      supplier,
      defaults: defaults ?? null,
      prices: prices.map((p) => ({
        label: `${p.variantCode} · ${p.variantName}`,
        value: `${trPrice(p.unitPrice)} ${p.currencyCode}${p.minQty !== '0' ? ` (≥ ${trQty(p.minQty)})` : ''}`,
      })),
      tracked,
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
        doc?.status === 'pending_approval'
          ? {
              variant: 'info',
              message: __('Sipariş onay bekliyor. {approvalReason}', { approvalReason: doc.approvalReason }).trim(),
              ...(doc.approvalRequestId ? { href: `/base/approvals/${doc.approvalRequestId}` } : {}),
            }
          : doc?.status === 'cancelled' && doc.cancelReason
            ? { variant: 'neutral', message: __('İptal gerekçesi: {cancelReason}', { cancelReason: doc.cancelReason }) }
            : null,
      lines: lines.map((l) => ({
        ...l,
        name: variantName.get(l.variantId) ?? l.description,
        qtyText: trQty(l.qtyOrdered),
        priceText: trPrice(l.unitPrice),
        sourceText: PRICE_SOURCE[l.priceSource] ?? l.priceSource,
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
        receipt: doc ? (LEVEL[doc.receiptStatus] ?? doc.receiptStatus) : '',
        bill: doc ? (LEVEL[doc.billStatus] ?? doc.billStatus) : '',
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
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  // Onayda başarı mesajı gösterilmez: durum bandı nedenini söyler.
  const saved = key === 'confirm' ? (doc.status === 'confirmed' ? __('Sipariş onaylandı.') : '') : (SAVED[key] ?? '')
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = headerValues(ctx)
  try {
    await ctx.commands.dispatch(UpdatePurchaseOrder, {
      ...headerInput(v),
      id: ctx.params.id!,
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('orders.show', { id: ctx.params.id! })}?saved=header`)
  } catch (error) {
    return form(ctx, await load(ctx), v, { failure: formFailure(error) }, 422)
  }
}

/** Kayıtlı satırı komut girdisine çevirir (satır listesi her işlemde bütün gönderilir). */
const asInput = (l: PurchaseOrderLineDto): PurchaseOrderLineInput => ({
  variantId: l.variantId,
  description: l.description,
  qty: l.qtyOrdered,
  uomCode: l.uomCode,
  ...(l.priceSource === 'manual' ? { unitPrice: l.unitPrice } : {}),
  discount: l.discount,
  ...(l.withholdingCode ? { withholdingCode: l.withholdingCode } : {}),
  ...(l.expectedDate ? { expectedDate: l.expectedDate } : {}),
  ...(l.requisitionLineId ? { requisitionLineId: l.requisitionLineId } : {}),
})

const LINE_KEYS = [
  'variantId',
  'description',
  'qty',
  'uomCode',
  'unitPrice',
  'discount',
  'withholdingCode',
  'expectedDate',
]

export async function addLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const v: Values = Object.fromEntries(LINE_KEYS.map((k) => [k, str(ctx.body[k])]))
  const line: Record<string, string> = {}
  for (const key of LINE_KEYS) if (v[key]) line[key] = v[key]
  const index = doc.lines.length
  try {
    await ctx.commands.dispatch(SavePurchaseOrderLines, {
      id: doc.id,
      version: doc.version,
      lines: [...doc.lines.map(asInput), line as unknown as PurchaseOrderLineInput],
    })
    return respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=lines#lines`)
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
    return form(ctx, doc, valuesOf(doc), { line: { values: v, failure: { ...failure, fields } } }, 422)
  }
}

export async function removeLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  try {
    await ctx.commands.dispatch(SavePurchaseOrderLines, {
      id: doc.id,
      version: doc.version,
      lines: doc.lines.filter((l) => l.id !== ctx.params.lineId).map(asInput),
    })
    return respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=lines#lines`)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

/** Süreç düğmeleri: onayla, kapat, iptal et. */
export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  const back = (saved: string) => respond.redirect(`${ctx.url('orders.show', { id: doc.id })}?saved=${saved}`)
  try {
    if (action === 'confirm') await ctx.commands.dispatch(ConfirmPurchaseOrder, ref)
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
