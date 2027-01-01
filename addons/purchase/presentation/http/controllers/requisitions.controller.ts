/** Satın alma · Talepler (Modül Kitapçığı 15.7): liste, kayıt, süreç düğmeleri ve siparişe aktarma. */
import { __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ApprovePurchaseRequisition,
  CancelPurchaseRequisition,
  ConvertPurchaseRequisition,
  CreatePurchaseRequisition,
  DeletePurchaseRequisition,
  GetPurchaseRequisition,
  GetRequisitionLookups,
  ListRequisitionPool,
  RejectPurchaseRequisition,
  SubmitPurchaseRequisition,
  UpdatePurchaseRequisition,
  PagePurchaseRequisitions,
  type PurchaseLookupsDto,
  type PurchaseRequisitionDetailDto,
  type PurchaseRequisitionInput,
  type PurchaseRequisitionLineInput,
  type RequisitionStatusDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'

export const REQUISITION_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  submitted: { text: 'Onayda', variant: 'warning' },
  approved: { text: 'Onaylı', variant: 'success' },
  rejected: { text: 'Reddedildi', variant: 'danger' },
  in_progress: { text: 'Siparişe aktarılıyor', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const PROGRESS: Record<string, { text: string; variant: string }> = translated({
  open: { text: 'Sipariş bekliyor', variant: 'neutral' },
  rfq: { text: 'Teklif toplanıyor', variant: 'info' },
  draft: { text: 'Sipariş hazırlanıyor', variant: 'info' },
  ordered: { text: 'Sipariş verildi', variant: 'info' },
  partial: { text: 'Kısmen geldi', variant: 'warning' },
  received: { text: 'Geldi', variant: 'success' },
})
const SOURCE: Record<string, string> = translated({ manual: 'Elle', reorder: 'İkmal önerisi', api: 'Entegrasyon' })
/** Yeni satır için boş form satırı sayısı */
const BLANK_ROWS = 3
const LINE_KEYS = [
  'variantId',
  'description',
  'qty',
  'uomCode',
  'estimatedPrice',
  'suggestedSupplierId',
  'neededBy',
] as const
type LineValues = Record<(typeof LINE_KEYS)[number], string>
interface Values {
  department: string
  neededBy: string
  warehouseId: string
  reason: string
  lines: LineValues[]
}

const emptyLine = (): LineValues => Object.fromEntries(LINE_KEYS.map((k) => [k, ''])) as LineValues

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'requester', label: 'Talep eden' },
  { value: 'department', label: 'Departman' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = str(ctx.query.status)
  const filter =
    status === 'to-order'
      ? { toOrder: true }
      : status === 'awaiting'
        ? { awaitingDecision: true }
        : status && REQUISITION_STATUS[status]
          ? { status: status as RequisitionStatusDto }
          : {}
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PagePurchaseRequisitions, { ...filter, grid })
  return respond.view('purchase::requisitions/index', {
    ...pageGrid(grid, page, FIELDS, (r) => ({
      id: r.id,
      number: r.number,
      requester: r.requestedByName || '–',
      department: r.department,
      neededBy: dmy(r.neededBy),
      source: SOURCE[r.source] ?? r.source,
      lines: `${r.orderedLineCount}/${r.lineCount}`,
      total: r.estimatedTotal === '0.00' ? '' : trMoney(r.estimatedTotal),
      badge: REQUISITION_STATUS[r.status] ?? { text: r.status, variant: 'neutral' },
    })),
    statusLabel:
      status === 'to-order'
        ? __('Siparişe aktarılacak')
        : status === 'awaiting'
          ? __('Onayımı bekleyen')
          : (REQUISITION_STATUS[status]?.text ?? ''),
    canCreate: await ctx.can('purchase.requisition.create'),
    links: { show: (id: string) => ctx.url('requisitions.show', { id }), create: ctx.url('requisitions.new') },
  })
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  return form(ctx, undefined, { department: '', neededBy: '', warehouseId: '', reason: '', lines: [] }, {})
}

function read(ctx: HttpRequestContext): Values {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, 200)
  const lines: LineValues[] = []
  for (let i = 0; i < count; i++)
    lines.push(Object.fromEntries(LINE_KEYS.map((k) => [k, str(ctx.body[`l${i}_${k}`]).trim()])) as LineValues)
  return {
    department: str(ctx.body.department).trim(),
    neededBy: str(ctx.body.neededBy),
    warehouseId: str(ctx.body.warehouseId),
    reason: str(ctx.body.reason).trim(),
    lines: lines.filter((l) => l.variantId || l.description || l.qty),
  }
}

function toInput(v: Values): PurchaseRequisitionInput {
  return {
    ...(v.department ? { department: v.department } : {}),
    ...(v.neededBy ? { neededBy: v.neededBy } : {}),
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    ...(v.reason ? { reason: v.reason } : {}),
    lines: v.lines.map(
      (l) =>
        Object.fromEntries(
          LINE_KEYS.filter((k) => l[k] !== '').map((k) => [k, l[k]])
        ) as unknown as PurchaseRequisitionLineInput
    ),
  }
}

const valuesOf = (doc: PurchaseRequisitionDetailDto): Values => ({
  department: doc.department,
  neededBy: doc.neededBy,
  warehouseId: doc.warehouseId ?? '',
  reason: doc.reason,
  lines: doc.lines.map((l) => ({
    variantId: l.variantId ?? '',
    description: l.description,
    qty: l.qty,
    uomCode: l.uomCode,
    estimatedPrice: l.estimatedPrice,
    suggestedSupplierId: l.suggestedSupplierId ?? '',
    neededBy: l.neededBy,
  })),
})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreatePurchaseRequisition, toInput(v))
    return respond.redirect(`${ctx.url('requisitions.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  created: 'Talep taslağı açıldı. Kontrol edip onaya gönderin.',
  header: 'Talep kaydedildi.',
  submit: 'Talep gönderildi.',
  approve: 'Talep onaylandı.',
  reject: 'Talep reddedildi.',
  cancel: 'Talep iptal edildi.',
})

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetPurchaseRequisition, { id: ctx.params.id! })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const key = str(ctx.query.saved)
  const orders = str(ctx.query.orders)
  const saved =
    key === 'convert' ? __('Siparişe aktarıldı: {orders}. Taslak siparişleri kontrol edip onaylayın.', { orders }) : SAVED[key]
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdatePurchaseRequisition, {
      ...toInput(v),
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
    })
    return respond.redirect(`${ctx.url('requisitions.show', { id: doc.id })}?saved=header`)
  } catch (error) {
    return form(ctx, doc, v, { failure: formFailure(error) }, 422)
  }
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  const note = str(ctx.body.note).trim()
  try {
    if (action === 'submit') await ctx.commands.dispatch(SubmitPurchaseRequisition, ref)
    else if (action === 'approve')
      await ctx.commands.dispatch(ApprovePurchaseRequisition, { ...ref, ...(note ? { note } : {}) })
    else if (action === 'reject') await ctx.commands.dispatch(RejectPurchaseRequisition, { ...ref, note })
    else if (action === 'cancel') await ctx.commands.dispatch(CancelPurchaseRequisition, ref)
    else if (action === 'convert') {
      const lines = doc.lines
        .filter((l) => !l.orderLineId && str(ctx.body[`c_${l.id}`]) === 'true')
        .map((l) => ({
          lineId: l.id,
          ...(str(ctx.body[`s_${l.id}`]) ? { supplierId: str(ctx.body[`s_${l.id}`]) } : {}),
          ...(str(ctx.body[`v_${l.id}`]) ? { variantId: str(ctx.body[`v_${l.id}`]) } : {}),
        }))
      const result = await ctx.commands.dispatch(ConvertPurchaseRequisition, { ...ref, lines })
      const numbers = encodeURIComponent(result.orders.map((o) => o.number).join(', '))
      return respond.redirect(`${ctx.url('requisitions.show', { id: doc.id })}?saved=convert&orders=${numbers}`)
    }
    return respond.redirect(`${ctx.url('requisitions.show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  return respond.view('purchase::requisitions/delete', {
    doc,
    links: {
      show: ctx.url('requisitions.show', { id: doc.id }),
      destroy: ctx.url('requisitions.destroy', { id: doc.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePurchaseRequisition, { id: ctx.params.id! })
    return respond.redirect(ctx.url('requisitions.index'))
  } catch (error) {
    const doc = await load(ctx)
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

async function form(
  ctx: HttpRequestContext,
  doc: PurchaseRequisitionDetailDto | undefined,
  values: Values,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const [lookups, canUpdate, canSubmit, canApprove, canOrder] = await Promise.all([
    ctx.queries.ask(GetRequisitionLookups, {}) as Promise<PurchaseLookupsDto>,
    ctx.can('purchase.requisition.update'),
    ctx.can('purchase.requisition.submit'),
    ctx.can('purchase.requisition.approve'),
    ctx.can('purchase.order.create'),
  ])
  const s = doc?.status ?? 'draft'
  const editable = !doc
    ? await ctx.can('purchase.requisition.create')
    : canUpdate && (s === 'draft' || s === 'rejected')
  const rows = editable ? [...values.lines, ...Array.from({ length: BLANK_ROWS }, emptyLine)] : values.lines
  const decidable = !!doc && s === 'submitted' && !doc.approvalRequestId && canApprove
  const convertible = !!doc && (s === 'approved' || s === 'in_progress') && canOrder
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc && canSubmit && (s === 'draft' || s === 'rejected'))
    actions.push({ text: __('Onaya gönder'), icon: 'ti ti-send', form: 'act-submit' })
  if (decidable) actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-approve' })
  if (doc && canUpdate && ['draft', 'submitted', 'approved', 'rejected'].includes(s))
    actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  const variants = lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code }))
  const suppliers = lookups.suppliers.map((x) => ({ value: x.id, label: x.name, sublabel: x.code }))
  const unitName = new Map(lookups.units.map((u) => [u.code, u.name]))
  // Önerilen tedarikçi yoksa "Satın alınacaklar" ekranındaki en uygun tedarikçi seçili gelir.
  const best = new Map(convertible ? (await ctx.queries.ask(ListRequisitionPool, {})).map((l) => [l.lineId, l.supplierId]) : [])
  const issues = extra.failure ? Object.entries(extra.failure.fields).map((e) => e[1]) : []
  return respond.view(
    'purchase::requisitions/form',
    {
      doc: doc ?? null,
      values,
      rows,
      editable,
      decidable,
      convertible,
      deletable: !!doc && canUpdate && (s === 'draft' || s === 'cancelled'),
      actions,
      issues,
      badge: doc ? (REQUISITION_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      meta: doc
        ? [
            { icon: 'ti ti-user', text: doc.requestedByName || __('Sistem') },
            { icon: 'ti ti-calendar', text: __('Açılış {createdAt}', { createdAt: dmy(doc.createdAt) }) },
            ...(doc.neededBy ? [{ icon: 'ti ti-truck-delivery', text: __('İhtiyaç {neededBy}', { neededBy: dmy(doc.neededBy) }) }] : []),
            { icon: 'ti ti-tag', text: SOURCE[doc.source] ?? doc.source },
            ...(doc.estimatedTotal !== '0.00'
              ? [{ icon: 'ti ti-receipt', text: __('Tahmini {estimatedTotal} TL', { estimatedTotal: trMoney(doc.estimatedTotal) }) }]
              : []),
          ]
        : [],
      view: (doc?.lines ?? []).map((l) => ({
        id: l.id,
        name: l.description,
        code: l.variantCode,
        catalog: !!l.variantId,
        qty: trQty(l.qty),
        unitName: unitName.get(l.uomCode) ?? l.uomCode,
        price: l.estimatedPrice ? trPrice(l.estimatedPrice) : '',
        supplierId: l.suggestedSupplierId ?? best.get(l.id) ?? '',
        supplier: l.suggestedSupplierName,
        neededBy: dmy(l.neededBy),
        orderNo: l.orderNo,
        orderUrl: l.orderId ? ctx.url('orders.show', { id: l.orderId }) : '',
        open: !l.orderLineId,
        // Talep edenin sorduğu: malım nerede, ne zaman gelir?
        progress: ['approved', 'in_progress', 'done'].includes(s) ? PROGRESS[l.progress] : null,
        due: l.progress === 'received' ? '' : dmy(l.dueDate),
      })),
      options: {
        variants,
        suppliers,
        units: lookups.units.map((u) => ({ value: u.code, label: `${u.code} · ${u.name}` })),
        warehouses: lookups.warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
      },
      stockInstalled: lookups.stockInstalled,
      ...extra,
      links: {
        index: ctx.url('requisitions.index'),
        action: doc ? ctx.url('requisitions.update', { id: doc.id }) : ctx.url('requisitions.store'),
        act: (a: string) => (doc ? ctx.url('requisitions.act', { id: doc.id, action: a }) : ''),
        remove: doc ? ctx.url('requisitions.delete', { id: doc.id }) : '',
        rfq:
          doc && convertible && (await ctx.can('purchase.rfq.create'))
            ? `${ctx.url('rfqs.new')}?requisitionId=${doc.id}`
            : '',
      },
    },
    status
  )
}
