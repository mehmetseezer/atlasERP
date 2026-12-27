/** Satın alma · Sözleşmeler (Modül Kitapçığı 15.7): çerçeve sözleşme listesi, kaydı ve siparişe çekme. */
import { __, translated, decimalText } from '@atlas/kernel'
import { gridPage, openRows, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ActivateAgreement,
  CancelAgreement,
  CreateAgreement,
  CreateOrderFromAgreement,
  DeleteAgreement,
  GetAgreement,
  GetPurchaseLookups,
  ListAgreements,
  UpdateAgreement,
  type AgreementDetailDto,
  type AgreementInput,
  type AgreementStatusDto,
  type AgreementTypeDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trPrice, trQty, type FormFailure } from '../form-errors.ts'

export const AGREEMENT_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  active: { text: 'Etkin', variant: 'success' },
  expired: { text: 'Süresi doldu', variant: 'warning' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const TYPE: Record<string, string> = translated({ price: 'Fiyat sözleşmesi', quantity: 'Miktar sözleşmesi' })
const BLANK_ROWS = 3
interface LineValues {
  variantId: string
  unitPrice: string
  qtyCommitted: string
}
interface Values {
  supplierId: string
  type: string
  validFrom: string
  validTo: string
  currencyCode: string
  notes: string
  lines: LineValues[]
}
const blank = (): LineValues => ({ variantId: '', unitPrice: '', qtyCommitted: '' })

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = str(ctx.query.status)
  const rows = await ctx.queries.ask(
    ListAgreements,
    AGREEMENT_STATUS[status] ? { status: status as AgreementStatusDto } : {}
  )
  return respond.view('purchase::agreements/index', {
    ...gridPage(
      ctx.query,
      openRows(ctx.query, rows, ['draft', 'active']).map((a) => ({
        id: a.id,
        number: a.number,
        supplier: a.supplierName,
        type: TYPE[a.type] ?? a.type,
        validity: `${dmy(a.validFrom)} – ${dmy(a.validTo)}`,
        currency: a.currencyCode,
        daysLeft: a.daysLeft === null ? '' : __('{daysLeft} gün', { daysLeft: a.daysLeft }),
        badge: AGREEMENT_STATUS[a.status] ?? { text: a.status, variant: 'neutral' },
      })),
      [
        { value: 'number', label: __('Numara') },
        { value: 'supplier', label: __('Tedarikçi') },
      ]
    ),
    canManage: await ctx.can('purchase.agreement.manage'),
    links: { show: (id: string) => ctx.url('agreements.show', { id }), create: ctx.url('agreements.new') },
  })
}

export const create = (ctx: HttpRequestContext) =>
  form(
    ctx,
    undefined,
    {
      supplierId: str(ctx.query.supplier),
      type: 'price',
      validFrom: '',
      validTo: '',
      currencyCode: '',
      notes: '',
      lines: [],
    },
    {}
  )

function read(ctx: HttpRequestContext): Values {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, 200)
  const lines: LineValues[] = []
  for (let i = 0; i < count; i++)
    lines.push({
      variantId: str(ctx.body[`l${i}_variantId`]),
      unitPrice: str(ctx.body[`l${i}_unitPrice`]).trim(),
      qtyCommitted: str(ctx.body[`l${i}_qtyCommitted`]).trim(),
    })
  return {
    supplierId: str(ctx.body.supplierId),
    type: str(ctx.body.type) || 'price',
    validFrom: str(ctx.body.validFrom),
    validTo: str(ctx.body.validTo),
    currencyCode: str(ctx.body.currencyCode),
    notes: str(ctx.body.notes).trim(),
    lines: lines.filter((l) => l.variantId || l.unitPrice),
  }
}

const toInput = (v: Values): AgreementInput => ({
  supplierId: v.supplierId,
  type: v.type as AgreementTypeDto,
  validFrom: v.validFrom,
  validTo: v.validTo,
  ...(v.currencyCode ? { currencyCode: v.currencyCode } : {}),
  ...(v.notes ? { notes: v.notes } : {}),
  lines: v.lines.map((l) => ({
    variantId: l.variantId,
    unitPrice: l.unitPrice,
    ...(l.qtyCommitted ? { qtyCommitted: l.qtyCommitted } : {}),
  })),
})

const valuesOf = (d: AgreementDetailDto): Values => ({
  supplierId: d.supplierId,
  type: d.type,
  validFrom: d.validFrom,
  validTo: d.validTo,
  currencyCode: d.currencyCode,
  notes: d.notes,
  lines: d.lines.map((l) => ({
    variantId: l.variantId,
    unitPrice: l.unitPrice,
    qtyCommitted: l.qtyCommitted === '0' ? '' : l.qtyCommitted,
  })),
})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreateAgreement, toInput(v))
    return respond.redirect(`${ctx.url('agreements.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  created: 'Sözleşme taslağı açıldı. Kontrol edip etkinleştirin.',
  header: 'Sözleşme kaydedildi.',
  activate: 'Sözleşme etkinleştirildi; fiyatları siparişte önceliklidir.',
  cancel: 'Sözleşme iptal edildi.',
})

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetAgreement, { id: ctx.params.id! })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const saved = SAVED[str(ctx.query.saved)]
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateAgreement, {
      ...toInput(v),
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
    })
    return respond.redirect(`${ctx.url('agreements.show', { id: doc.id })}?saved=header`)
  } catch (error) {
    return form(ctx, doc, v, { failure: formFailure(error) }, 422)
  }
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'activate') await ctx.commands.dispatch(ActivateAgreement, ref)
    else if (action === 'cancel') await ctx.commands.dispatch(CancelAgreement, ref)
    else if (action === 'delete') {
      await ctx.commands.dispatch(DeleteAgreement, { id: doc.id })
      return respond.redirect(ctx.url('agreements.index'))
    } else if (action === 'order') {
      // Siparişe çek: miktar girilen satırlar sözleşme fiyatıyla taslak siparişe gider.
      const lines = doc.lines
        .map((l) => ({ variantId: l.variantId, qty: str(ctx.body[`q_${l.id}`]).trim() }))
        .filter((l) => l.qty !== '' && l.qty !== '0')
      const r = await ctx.commands.dispatch(CreateOrderFromAgreement, { agreementId: doc.id, lines })
      return respond.redirect(`${ctx.url('orders.show', { id: r.orderId })}?saved=created`)
    }
    return respond.redirect(`${ctx.url('agreements.show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

async function form(
  ctx: HttpRequestContext,
  doc: AgreementDetailDto | undefined,
  values: Values,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const [lookups, canManage, canOrder] = await Promise.all([
    ctx.queries.ask(GetPurchaseLookups, {}),
    ctx.can('purchase.agreement.manage'),
    ctx.can('purchase.order.create'),
  ])
  const s = doc?.status ?? 'draft'
  const editable = canManage && s === 'draft'
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc && canManage && s === 'draft')
    actions.push({ text: __('Etkinleştir'), icon: 'ti ti-circle-check', form: 'act-activate' })
  if (doc && canManage && (s === 'active' || s === 'expired'))
    actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  if (doc && canManage && (s === 'draft' || s === 'cancelled'))
    actions.push({ text: __('Sil'), icon: 'ti ti-trash', form: 'act-delete' })
  const rows = editable ? [...values.lines, ...Array.from({ length: BLANK_ROWS }, blank)] : values.lines
  const issues = extra.failure ? Object.entries(extra.failure.fields).map((e) => e[1]) : []
  return respond.view(
    'purchase::agreements/form',
    {
      doc: doc ?? null,
      values,
      rows,
      editable,
      orderable: !!doc && canOrder && s === 'active',
      expired: s === 'expired',
      actions,
      issues,
      badge: doc ? (AGREEMENT_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      meta: doc
        ? [
            { icon: 'ti ti-building', text: doc.supplierName },
            { icon: 'ti ti-calendar', text: `${dmy(doc.validFrom)} – ${dmy(doc.validTo)}` },
            ...(doc.daysLeft !== null ? [{ icon: 'ti ti-calendar', text: __('Bitişe {daysLeft} gün', { daysLeft: doc.daysLeft }) }] : []),
            { icon: 'ti ti-tag', text: `${TYPE[doc.type] ?? doc.type} · ${doc.currencyCode}` },
          ]
        : [],
      usage: doc
        ? doc.lines.map((l) => ({
            id: l.id,
            name: l.variantName,
            code: l.variantCode,
            price: `${trPrice(l.unitPrice)} ${doc.currencyCode}`,
            committed: l.qtyCommitted === '0' ? '–' : trQty(l.qtyCommitted),
            ordered: trQty(l.qtyOrdered),
            percent: l.usagePercent ? `%${decimalText(l.usagePercent)}` : '–',
            over: !!l.usagePercent && Number(l.usagePercent) > 100,
          }))
        : [],
      options: {
        suppliers: lookups.suppliers.map((x) => ({ value: x.id, label: x.name, sublabel: x.code })),
        variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        types: Object.entries(TYPE).map(([value, label]) => ({ value, label })),
      },
      ...extra,
      links: {
        index: ctx.url('agreements.index'),
        action: doc ? ctx.url('agreements.update', { id: doc.id }) : ctx.url('agreements.store'),
        act: (a: string) => (doc ? ctx.url('agreements.act', { id: doc.id, action: a }) : ''),
      },
    },
    status
  )
}
