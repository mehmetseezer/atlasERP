/**
 * Satış iadesi ekranları (Modül Kitapçığı sales, iş kuralı 11): iade siparişleri listesi, siparişten
 * iade açma, taslak iadeyi düzenleme, onaylama ve iptal. İade edilebilir miktar sevk edilen
 * miktardan önceki onaylı iadeler düşülerek bulunur; sınır komutta denetlenir.
 */
import { __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelSalesReturn,
  ConfirmSalesReturn,
  CreateSalesReturn,
  DeleteSalesReturn,
  GetSalesOrder,
  GetSalesReturn,
  GetSalesReturnInvoicing,
  InvoiceSalesReturn,
  ListReturnReasons,
  ListReturnableLines,
  UpdateSalesReturn,
  PageSalesReturns,
  type SalesReturnDetailDto,
  type SalesReturnInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, trQty } from '../../../application/format.ts'
import { invoiceUrl } from './documents.controller.ts'

export const RETURN_STATUS: Record<string, { text: string; variant: string }> = translated({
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
const REFUND = translated({ credit_note: 'İade faturası (alacak dekontu)', replacement: 'Yerine ürün gönderimi' } as const)
const CONDITION = translated({ resellable: 'Satılabilir', damaged: 'Hasarlı' } as const)

const SAVED: Record<string, string> = translated({
  created: 'İade taslağı açıldı. Miktarları kontrol edip onaylayın.',
  saved: 'İade kaydedildi.',
  confirm: 'İade onaylandı; sipariş satırlarının iade miktarı güncellendi.',
  cancel: 'İade iptal edildi.',
  invoice: 'Sipariş birden çok faturaya bölündüğü için her fatura için ayrı bir iade faturası taslağı açıldı.',
})

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'order', label: 'Sipariş' },
  { value: 'customer', label: 'Müşteri' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = typeof ctx.query.status === 'string' ? ctx.query.status : ''
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageSalesReturns, {
    ...(status === 'draft' || status === 'confirmed' || status === 'cancelled' ? { status } : {}),
    grid,
  })
  return respond.view('sales::returns/index', {
    status,
    statusLabel: status ? (RETURN_STATUS[status]?.text ?? status) : '',
    ...pageGrid(grid, page, FIELDS, (r) => ({
      id: r.id,
      number: r.number,
      order: r.orderNumber,
      orderId: r.orderId,
      customer: r.customerName || r.customerId,
      customerCode: r.customerCode,
      date: dmy(r.returnDate),
      refund: REFUND[r.refundMethod],
      badge: RETURN_STATUS[r.status] ?? { text: r.status, variant: 'neutral' },
    })),
    statusFilters: Object.entries(RETURN_STATUS).map(([value, l]) => ({
      value,
      text: l.text,
      href: `${ctx.url('returns.index')}?status=${value}`,
    })),
    links: {
      all: ctx.url('returns.index'),
      orders: `${ctx.url('orders.index')}?status=confirmed`,
      show: (id: string) => ctx.url('returns.show', { id }),
      order: (id: string) => ctx.url('orders.show', { id }),
    },
  })
}

type Values = Record<string, string>

/** Formdaki satır alanları `qty_<sipariş satırı>` ve `cond_<sipariş satırı>` adını taşır. */
function readForm(ctx: HttpRequestContext, orderId: string, lineIds: readonly string[]) {
  const values: Values = {
    returnDate: str(ctx.body.returnDate),
    reasonId: str(ctx.body.reasonId),
    refundMethod: str(ctx.body.refundMethod) || 'credit_note',
    notes: str(ctx.body.notes),
  }
  const sent: string[] = []
  const lines: Array<{ orderLineId: string; qty: string; condition: 'resellable' | 'damaged' }> = []
  for (const id of lineIds) {
    const q = str(ctx.body[`qty_${id}`]).trim().replace(',', '.')
    const c = str(ctx.body[`cond_${id}`]) === 'damaged' ? 'damaged' : 'resellable'
    values[`qty_${id}`] = str(ctx.body[`qty_${id}`])
    values[`cond_${id}`] = c
    if (q && Number(q) !== 0) {
      sent.push(id)
      lines.push({ orderLineId: id, qty: q, condition: c })
    }
  }
  const input: SalesReturnInput = {
    orderId,
    ...(values.returnDate ? { returnDate: values.returnDate } : {}),
    ...(values.reasonId ? { reasonId: values.reasonId } : {}),
    refundMethod: values.refundMethod === 'replacement' ? 'replacement' : 'credit_note',
    ...(values.notes ? { notes: values.notes } : {}),
    lines,
  }
  return { values, input, sent }
}

/** Komutun `lines.<sıra>.alan` hatalarını formdaki sipariş satırına bağlar. */
function lineErrors(failure: FormFailure, sent: readonly string[]): FormFailure {
  const fields: Record<string, string> = {}
  for (const [path, message] of Object.entries(failure.fields)) {
    const m = /^lines\.(\d+)\.(.+)$/.exec(path)
    const id = m ? sent[Number(m[1])] : undefined
    if (m && id) fields[`${m[2]}_${id}`] = message
    else fields[path] = message
  }
  return { ...failure, fields }
}

async function form(
  ctx: HttpRequestContext,
  orderId: string,
  doc: SalesReturnDetailDto | undefined,
  values: Values,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [order, returnable, reasons, canCreate, canConfirm, invoicing] = await Promise.all([
    ctx.queries.ask(GetSalesOrder, { id: orderId }),
    ctx.queries.ask(ListReturnableLines, { orderId }),
    ctx.queries.ask(ListReturnReasons, {}),
    ctx.can('sales.return.create'),
    ctx.can('sales.return.confirm'),
    doc ? ctx.queries.ask(GetSalesReturnInvoicing, { id: doc.id }) : undefined,
  ])
  const draft = !doc || doc.status === 'draft'
  const editable = draft && canCreate
  const actions: Array<{ text: string; icon: string; form?: string; href?: string; variant?: string }> = []
  if (doc && doc.status === 'draft') {
    if (canConfirm)
      actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-confirm', variant: 'primary' })
    if (canCreate) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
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
  const deletable = !!doc && canCreate && doc.status !== 'confirmed'
  const badge = doc ? (RETURN_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null
  // Onaylı ya da iptal iadede satırlar iadenin kendi kaydından okunur.
  const lines = draft
    ? returnable.map((l) => ({
        id: l.orderLineId,
        sequence: l.sequence,
        code: l.variantCode,
        description: l.description,
        uom: l.uomCode ?? '',
        delivered: trQty(l.qtyDelivered),
        returned: trQty(l.qtyReturned),
        returnable: trQty(l.qtyReturnable),
        none: Number(l.qtyReturnable) <= 0,
        qty: values[`qty_${l.orderLineId}`] ?? '',
        condition: values[`cond_${l.orderLineId}`] ?? 'resellable',
      }))
    : []
  const fixed = !draft
    ? (doc?.lines ?? []).map((l) => ({
        code: l.variantCode,
        description: l.description,
        qty: trQty(l.qty),
        uom: l.uomCode ?? '',
        condition: CONDITION[l.condition],
      }))
    : []
  const reasonName = new Map(reasons.map((r) => [r.id, r.name]))
  return respond.view(
    'sales::returns/form',
    {
      doc: doc ?? null,
      order,
      values,
      editable,
      deletable,
      actions,
      badge,
      lines,
      fixed,
      invoices: (invoicing?.invoices ?? []).map((i) => ({
        number: i.number || __('Taslak'),
        date: dmy(i.invoiceDate),
        href: invoiceUrl(i.id),
        badge: INVOICE_STATUS[i.status] ?? { text: i.status, variant: 'neutral' },
      })),
      ...extra,
      text: {
        date: doc ? dmy(doc.returnDate) : '',
        refund: doc ? REFUND[doc.refundMethod] : '',
        reason: doc?.reasonId ? (reasonName.get(doc.reasonId) ?? '') : '',
        orderDate: dmy(order.documentDate),
      },
      options: {
        reasons: reasons.filter((r) => r.isActive).map((r) => ({ value: r.id, label: r.name, sublabel: r.code })),
        refunds: Object.entries(REFUND).map(([value, label]) => ({ value, label })),
        conditions: Object.entries(CONDITION).map(([value, label]) => ({ value, label })),
      },
      links: {
        index: ctx.url('returns.index'),
        order: ctx.url('orders.show', { id: order.id }),
        action: doc ? ctx.url('returns.update', { id: doc.id }) : ctx.url('returns.store'),
        act: (action: string) => (doc ? ctx.url('returns.act', { id: doc.id, action }) : ''),
        remove: doc ? ctx.url('returns.delete', { id: doc.id }) : '',
        reasons: ctx.url('return-reasons.index'),
      },
    },
    status
  )
}

const valuesOf = (d: SalesReturnDetailDto): Values => {
  const v: Values = {
    returnDate: d.returnDate,
    reasonId: d.reasonId ?? '',
    refundMethod: d.refundMethod,
    notes: d.notes,
  }
  for (const l of d.lines) {
    v[`qty_${l.orderLineId}`] = trQty(l.qty)
    v[`cond_${l.orderLineId}`] = l.condition
  }
  return v
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const orderId = typeof ctx.query.orderId === 'string' ? ctx.query.orderId : ''
  if (!orderId) return respond.redirect(`${ctx.url('orders.index')}?status=confirmed`)
  return form(ctx, orderId, undefined, { refundMethod: 'credit_note' }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const orderId = str(ctx.body.orderId)
  const returnable = await ctx.queries.ask(ListReturnableLines, { orderId })
  const { values, input, sent } = readForm(
    ctx,
    orderId,
    returnable.map((l) => l.orderLineId)
  )
  try {
    const doc = await ctx.commands.dispatch(CreateSalesReturn, input)
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, orderId, undefined, values, { failure: lineErrors(formFailure(error), sent) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetSalesReturn, { id: ctx.params.id! })
  const key = typeof ctx.query.saved === 'string' ? ctx.query.saved : ''
  return form(ctx, doc.orderId, doc, valuesOf(doc), SAVED[key] ? { saved: SAVED[key] } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetSalesReturn, { id: ctx.params.id! })
  const returnable = await ctx.queries.ask(ListReturnableLines, { orderId: doc.orderId })
  const { values, input, sent } = readForm(
    ctx,
    doc.orderId,
    returnable.map((l) => l.orderLineId)
  )
  try {
    await ctx.commands.dispatch(UpdateSalesReturn, {
      ...input,
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
    })
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=saved`)
  } catch (error) {
    return form(ctx, doc.orderId, doc, values, { failure: lineErrors(formFailure(error), sent) }, 422)
  }
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetSalesReturn, { id: ctx.params.id! })
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'confirm') await ctx.commands.dispatch(ConfirmSalesReturn, ref)
    else if (action === 'cancel') await ctx.commands.dispatch(CancelSalesReturn, ref)
    else if (action === 'invoice') {
      const { invoiceIds } = await ctx.commands.dispatch(InvoiceSalesReturn, { id: doc.id })
      if (invoiceIds.length === 1) return respond.redirect(invoiceUrl(invoiceIds[0]!))
    } else return respond.redirect(ctx.url('returns.show', { id: doc.id }))
    return respond.redirect(`${ctx.url('returns.show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return form(ctx, doc.orderId, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetSalesReturn, { id: ctx.params.id! })
  return respond.view('sales::returns/delete', {
    doc,
    title: __('{number} silinsin mi?', { number: doc.number }),
    links: {
      show: ctx.url('returns.show', { id: doc.id }),
      destroy: ctx.url('returns.destroy', { id: doc.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteSalesReturn, { id: ctx.params.id! })
    return respond.redirect(ctx.url('returns.index'))
  } catch (error) {
    const doc = await ctx.queries.ask(GetSalesReturn, { id: ctx.params.id! })
    return form(ctx, doc.orderId, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}
