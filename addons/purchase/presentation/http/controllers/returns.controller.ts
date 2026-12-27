/** Satın alma · İadeler (Modül Kitapçığı 15.7): liste, kayıt ve süreç düğmeleri. */
import { Quantity, __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  BillPurchaseReturn,
  CancelPurchaseReturn,
  ConfirmPurchaseReturn,
  CreatePurchaseReturn,
  DeletePurchaseReturn,
  GetPurchaseLookups,
  GetPurchaseOrder,
  GetPurchaseReturn,
  GetPurchaseReturnBilling,
  UpdatePurchaseReturn,
  PagePurchaseReturns,
  type PurchaseOrderDetailDto,
  type PurchaseReturnDetailDto,
} from '../../../contracts/index.ts'
import { billUrl as invoiceUrl } from './orders.controller.ts'
import { dmy, formFailure, str, trQty, type FormFailure } from '../form-errors.ts'

const STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  confirmed: { text: 'Onaylı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const INVOICE_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  pending_approval: { text: 'Onayda', variant: 'warning' },
  posted: { text: 'Kesinleşti', variant: 'info' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'orderNo', label: 'Sipariş' },
  { value: 'supplier', label: 'Tedarikçi' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PagePurchaseReturns, { grid })
  return respond.view('purchase::returns/index', {
    ...pageGrid(grid, page, FIELDS, (r) => ({
      id: r.id,
      number: r.number,
      orderNo: r.orderNo,
      supplier: r.supplierName,
      date: dmy(r.returnDate),
      reason: r.reason,
      transferNo: r.transferNo,
      badge: STATUS[r.status] ?? { text: r.status, variant: 'neutral' },
    })),
    links: { show: (id: string) => ctx.url('returns.show', { id }), orders: ctx.url('orders.index') },
  })
}

interface Line {
  orderLineId: string
  name: string
  code: string
  uomCode: string
  returnable: string
  qty: string
}

async function form(
  ctx: HttpRequestContext,
  order: PurchaseOrderDetailDto,
  doc: PurchaseReturnDetailDto | undefined,
  values: { returnDate: string; reason: string; fromQuarantine: boolean; qty: Record<string, string> },
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const canCreate = await ctx.can('purchase.return.create')
  const { stockInstalled } = await ctx.queries.ask(GetPurchaseLookups, {})
  const invoicing = doc ? await ctx.queries.ask(GetPurchaseReturnBilling, { id: doc.id }) : undefined
  const s = doc?.status ?? 'draft'
  const editable = canCreate && s === 'draft'
  const byLine = new Map((doc?.lines ?? []).map((l) => [l.orderLineId, l]))
  const lines: Line[] = order.lines
    .map((l) => {
      const saved = byLine.get(l.id)
      // Taslakta iade edilebilir = kabul − diğer onaylı iadeler; yeni iadede kabul − tüm iadeler.
      const q = (v: string) => Quantity.parse(v || '0', 'qty', 3)
      const left = saved ? q(saved.returnable) : q(l.qtyReceived).subtract(q(l.qtyReturned))
      return {
        orderLineId: l.id,
        name: l.description,
        code: l.variantCode,
        uomCode: l.uomCode,
        returnable: trQty(left.toDecimalString()),
        qty: values.qty[l.id] ?? (saved ? saved.qty : ''),
        left,
      }
    })
    .filter((l) =>
      doc && s !== 'draft'
        ? byLine.has(l.orderLineId)
        : l.left.compare(Quantity.parse('0', 'qty', 3)) > 0 || byLine.has(l.orderLineId)
    )
  const actions: Array<{ text: string; icon: string; form?: string; href?: string }> = []
  if (doc && s === 'draft' && canCreate) {
    actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-confirm' })
    actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  }
  // İade faturası: finance kurulu değilse düğme gizlidir; açık taslak varsa ona gidilir.
  const openInvoices = (invoicing?.invoices ?? []).filter((i) => i.status === 'draft' || i.status === 'pending_approval')
  if (openInvoices.length)
    actions.push({
      text: __('Taslak iade faturasını aç'),
      icon: 'ti ti-file-invoice',
      href: openInvoices.length === 1 ? invoiceUrl(openInvoices[0]!.id) : '#invoices',
    })
  else if (invoicing?.canInvoice)
    actions.push({ text: __('İade faturası aç'), icon: 'ti ti-file-invoice', form: 'act-invoice' })
  return respond.view(
    'purchase::returns/form',
    {
      doc: doc ?? null,
      order,
      lines,
      values,
      stockInstalled,
      editable,
      deletable: !!doc && canCreate && (s === 'draft' || s === 'cancelled'),
      actions,
      meta: doc
        ? [
            { icon: 'ti ti-receipt', text: __('Sipariş {number}', { number: order.number }) },
            { icon: 'ti ti-calendar', text: dmy(doc.returnDate) },
            ...(doc.transferNo ? [{ icon: 'ti ti-truck', text: __('Sevk emri {transferNo}', { transferNo: doc.transferNo }) }] : []),
          ]
        : [],
      badge: doc ? (STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      invoices: (invoicing?.invoices ?? []).map((i) => ({
        number: i.number || __('Taslak'),
        date: dmy(i.invoiceDate),
        href: invoiceUrl(i.id),
        badge: INVOICE_STATUS[i.status] ?? { text: i.status, variant: 'neutral' },
      })),
      ...extra,
      links: {
        index: ctx.url('returns.index'),
        order: ctx.url('orders.show', { id: order.id }),
        action: doc ? ctx.url('returns.update', { id: doc.id }) : ctx.url('returns.store'),
        act: (a: string) => (doc ? ctx.url('returns.act', { id: doc.id, action: a }) : ''),
        remove: doc ? ctx.url('returns.delete', { id: doc.id }) : '',
      },
    },
    status
  )
}

const read = (ctx: HttpRequestContext, order: PurchaseOrderDetailDto) => ({
  returnDate: str(ctx.body.returnDate),
  reason: str(ctx.body.reason),
  fromQuarantine: str(ctx.body.fromQuarantine) === 'true',
  qty: Object.fromEntries(order.lines.map((l) => [l.id, str(ctx.body[`qty_${l.id}`])])),
})
const linesOf = (v: ReturnType<typeof read>) =>
  Object.entries(v.qty)
    .filter(([, q]) => q !== '')
    .map(([orderLineId, q]) => ({ orderLineId, qty: q }))

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const orderId = typeof ctx.query.orderId === 'string' ? ctx.query.orderId : ''
  if (!orderId) return respond.redirect(ctx.url('orders.index'))
  const order = await ctx.queries.ask(GetPurchaseOrder, { id: orderId })
  return form(ctx, order, undefined, { returnDate: '', reason: '', fromQuarantine: false, qty: {} }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const order = await ctx.queries.ask(GetPurchaseOrder, { id: str(ctx.body.orderId) })
  const v = read(ctx, order)
  try {
    const doc = await ctx.commands.dispatch(CreatePurchaseReturn, {
      orderId: order.id,
      ...(v.returnDate ? { returnDate: v.returnDate } : {}),
      ...(v.reason ? { reason: v.reason } : {}),
      ...(v.fromQuarantine ? { fromQuarantine: true } : {}),
      lines: linesOf(v),
    })
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, order, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  created: 'İade taslağı açıldı. Miktarları kontrol edip onaylayın.',
  header: 'İade kaydedildi.',
  confirm: 'İade onaylandı.',
  cancel: 'İade iptal edildi.',
  invoice: 'Sipariş birden çok faturaya bölündüğü için her fatura için ayrı bir iade faturası taslağı açıldı.',
})

async function load(ctx: HttpRequestContext) {
  const doc = await ctx.queries.ask(GetPurchaseReturn, { id: ctx.params.id! })
  const order = await ctx.queries.ask(GetPurchaseOrder, { id: doc.orderId })
  return { doc, order }
}
const valuesOf = (doc: PurchaseReturnDetailDto) => ({
  returnDate: doc.returnDate,
  reason: doc.reason,
  fromQuarantine: doc.fromQuarantine,
  qty: Object.fromEntries(doc.lines.map((l) => [l.orderLineId, l.qty])),
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { doc, order } = await load(ctx)
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  return form(ctx, order, doc, valuesOf(doc), SAVED[key] ? { saved: SAVED[key] } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { doc, order } = await load(ctx)
  const v = read(ctx, order)
  try {
    await ctx.commands.dispatch(UpdatePurchaseReturn, {
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
      ...(v.returnDate ? { returnDate: v.returnDate } : {}),
      ...(v.reason ? { reason: v.reason } : {}),
      ...(v.fromQuarantine ? { fromQuarantine: true } : {}),
      lines: linesOf(v),
    })
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=header`)
  } catch (error) {
    return form(ctx, order, doc, v, { failure: formFailure(error) }, 422)
  }
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { doc, order } = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'confirm') await ctx.commands.dispatch(ConfirmPurchaseReturn, ref)
    else if (action === 'cancel') await ctx.commands.dispatch(CancelPurchaseReturn, ref)
    else if (action === 'invoice') {
      const { invoiceIds } = await ctx.commands.dispatch(BillPurchaseReturn, { id: doc.id })
      if (invoiceIds.length === 1) return respond.redirect(invoiceUrl(invoiceIds[0]!))
    }
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return form(ctx, order, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { doc } = await load(ctx)
  return respond.view('purchase::returns/delete', {
    doc,
    links: { show: ctx.url('returns.show', { id: doc.id }), destroy: ctx.url('returns.destroy', { id: doc.id }) },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePurchaseReturn, { id: ctx.params.id! })
    return respond.redirect(ctx.url('returns.index'))
  } catch (error) {
    const { doc, order } = await load(ctx)
    return form(ctx, order, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}
