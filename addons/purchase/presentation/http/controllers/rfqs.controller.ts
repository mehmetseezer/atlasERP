/** Satın alma · Teklifler (Modül Kitapçığı 15.7): teklif istekleri, teklif girişi, karşılaştırma ve kazanan. */
import { __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AwardRfq,
  CancelRfq,
  CreateRfq,
  EmailRfq,
  GetPurchaseLookups,
  GetPurchaseRequisition,
  GetRfq,
  GetRfqComparison,
  GetRfqEmailDraft,
  GetRfqPdf,
  ListRequisitionPool,
  SaveBid,
  SendRfq,
  UpdateRfq,
  PageRfqs,
  type RfqDetailDto,
  type RfqInput,
  type RfqStatusDto,
} from '../../../contracts/index.ts'
import { dmy, flag, formFailure, ids, list, str, trMoney, trPrice, trQty, type FormFailure } from '../form-errors.ts'
import { sumQty } from '../../../application/progress.ts'
import { rfqTodos } from '../signals.ts'
import { ORDER_STATUS } from './orders.controller.ts'

export const RFQ_STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  sent: { text: 'Gönderildi', variant: 'info' },
  bids_received: { text: 'Teklifler alındı', variant: 'warning' },
  awarded: { text: 'Sonuçlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
const BLANK_ROWS = 3
interface LineValues {
  variantId: string
  qty: string
  uomCode: string
  estimatedPrice: string
  requisitionLineIds: string
}
interface Values {
  supplierIds: string[]
  deadline: string
  currencyCode: string
  termsText: string
  lines: LineValues[]
}
const blank = (): LineValues => ({ variantId: '', qty: '', uomCode: '', estimatedPrice: '', requisitionLineIds: '' })

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'orderNo', label: 'Sipariş' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = str(ctx.query.status)
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageRfqs, { ...(RFQ_STATUS[status] ? { status: status as RfqStatusDto } : {}), grid })
  return respond.view('purchase::rfqs/index', {
    ...pageGrid(grid, page, FIELDS, (r) => ({
      id: r.id,
      number: r.number,
      suppliers: r.supplierNames.join(', '),
      deadline: dmy(r.deadline),
      bids: `${r.bidCount}/${r.supplierIds.length}`,
      orderNo: r.orderNo,
      badge: RFQ_STATUS[r.status] ?? { text: r.status, variant: 'neutral' },
    })),
    canCreate: await ctx.can('purchase.rfq.create'),
    links: { show: (id: string) => ctx.url('rfqs.show', { id }), create: ctx.url('rfqs.new') },
  })
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: Values = { supplierIds: [], deadline: '', currencyCode: 'TRY', termsText: '', lines: [] }
  const requisitionId = str(ctx.query.requisitionId)
  if (requisitionId) {
    // Talebin açık katalog satırları teklif isteğine taşınır; önerilen tedarikçiler seçili gelir.
    const req = await ctx.queries.ask(GetPurchaseRequisition, { id: requisitionId })
    const open = req.lines.filter((l) => !l.orderLineId && l.variantId)
    values.lines = open.map((l) => ({
      variantId: l.variantId!,
      qty: l.qty,
      uomCode: l.uomCode,
      estimatedPrice: l.estimatedPrice,
      requisitionLineIds: l.id,
    }))
    values.supplierIds = [...new Set(open.map((l) => l.suggestedSupplierId).filter((x): x is string => !!x))]
    values.termsText = __('Talep {number}', { number: req.number })
  }
  const wanted = new Set(ids(ctx.query.lines))
  if (wanted.size && (await ctx.can('purchase.order.create'))) {
    // Satın alınacaklardan gelen satırlar: aynı ürün ve birim tek satırda sorulur.
    const open = (await ctx.queries.ask(ListRequisitionPool, {})).filter((l) => wanted.has(l.lineId) && l.variantId && !l.rfq)
    values.lines = [...Map.groupBy(open, (l) => `${l.variantId}|${l.uomCode}`).values()].map((group) => ({
      variantId: group[0]!.variantId!,
      qty: sumQty(group.map((l) => l.qty)),
      uomCode: group[0]!.uomCode,
      estimatedPrice: group.find((l) => l.estimatedPrice)?.estimatedPrice ?? '',
      requisitionLineIds: group.map((l) => l.lineId).join(','),
    }))
    values.supplierIds = [...new Set(open.flatMap((l) => [...(l.supplierId ? [l.supplierId] : []), ...l.offers.slice(0, 3).map((o) => o.supplierId)]))]
    values.termsText = __('Talep {number}', { number: [...new Set(open.map((l) => l.requisitionNo))].join(', ') })
  }
  return form(ctx, undefined, values, {})
}

function read(ctx: HttpRequestContext): Values {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, 200)
  const lines: LineValues[] = []
  for (let i = 0; i < count; i++)
    lines.push({
      variantId: str(ctx.body[`l${i}_variantId`]),
      qty: str(ctx.body[`l${i}_qty`]).trim(),
      uomCode: str(ctx.body[`l${i}_uomCode`]),
      estimatedPrice: str(ctx.body[`l${i}_estimatedPrice`]).trim(),
      requisitionLineIds: str(ctx.body[`l${i}_requisitionLineIds`]),
    })
  return {
    supplierIds: list(ctx.body.supplierIds),
    deadline: str(ctx.body.deadline),
    currencyCode: str(ctx.body.currencyCode) || 'TRY',
    termsText: str(ctx.body.termsText).trim(),
    lines: lines.filter((l) => l.variantId || l.qty),
  }
}

const toInput = (v: Values): RfqInput => ({
  supplierIds: v.supplierIds,
  ...(v.deadline ? { deadline: v.deadline } : {}),
  currencyCode: v.currencyCode,
  ...(v.termsText ? { termsText: v.termsText } : {}),
  lines: v.lines.map((l) => ({
    variantId: l.variantId,
    qty: l.qty,
    ...(l.uomCode ? { uomCode: l.uomCode } : {}),
    ...(l.estimatedPrice ? { estimatedPrice: l.estimatedPrice } : {}),
    ...(l.requisitionLineIds ? { requisitionLineIds: l.requisitionLineIds.split(',').filter(Boolean) } : {}),
  })),
})

const valuesOf = (d: RfqDetailDto): Values => ({
  supplierIds: [...d.supplierIds],
  deadline: d.deadline,
  currencyCode: d.currencyCode,
  termsText: d.termsText,
  lines: d.lines.map((l) => ({
    variantId: l.variantId,
    qty: l.qty,
    uomCode: l.uomCode,
    estimatedPrice: l.estimatedPrice,
    requisitionLineIds: l.requisitionLineIds.join(','),
  })),
})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreateRfq, toInput(v))
    return respond.redirect(`${ctx.url('rfqs.show', { id: doc.id })}?saved=created`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

const SAVED: Record<string, string> = translated({
  created: 'Teklif isteği taslağı açıldı. Kontrol edip gönderin.',
  header: 'Teklif isteği kaydedildi.',
  send: 'Teklif isteği gönderildi. Gelen teklifleri tedarikçi bölümlerinden girin.',
  bid: 'Teklif kaydedildi.',
  award: 'Kazanan seçildi. Açılan taslak siparişleri kontrol edip onaylayın.',
  email: 'Teklif isteği e-posta kuyruğuna alındı. Durumunu Yazışma sekmesinde görebilirsiniz.',
  cancel: 'Teklif isteği iptal edildi.',
})

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetRfq, { id: ctx.params.id! })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const saved = SAVED[str(ctx.query.saved)]
  return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRfq, {
      ...toInput(v),
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
    })
    return respond.redirect(`${ctx.url('rfqs.show', { id: doc.id })}?saved=header`)
  } catch (error) {
    return form(ctx, doc, v, { failure: formFailure(error) }, 422)
  }
}

export async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const action = ctx.params.action ?? ''
  const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
  try {
    if (action === 'send') await ctx.commands.dispatch(SendRfq, ref)
    else if (action === 'cancel') await ctx.commands.dispatch(CancelRfq, ref)
    else if (action === 'award') {
      const reason = str(ctx.body.reason).trim()
      const bidId = str(ctx.body.bidId)
      const lines = doc.lines.map((l) => ({ rfqLineId: l.id, bidId: str(ctx.body[`w_${l.id}`]) })).filter((l) => l.bidId)
      await ctx.commands.dispatch(AwardRfq, { ...ref, ...(bidId ? { bidId } : { lines }), ...(reason ? { reason } : {}), ...(flag(ctx.body.savePrices) ? { savePrices: true } : {}) })
    } else if (action === 'email') {
      const recipients = list(ctx.body.mailTo).map((supplierId) => ({ supplierId, email: str(ctx.body[`to_${supplierId}`]).trim() }))
      await ctx.commands.dispatch(EmailRfq, { ...ref, subject: str(ctx.body.subject), body: str(ctx.body.body), recipients })
    } else if (action === 'bid') {
      const supplierId = str(ctx.body.supplierId)
      const lead = str(ctx.body.leadDays)
      await ctx.commands.dispatch(SaveBid, {
        rfqId: doc.id,
        supplierId,
        ...(str(ctx.body.validUntil) ? { validUntil: str(ctx.body.validUntil) } : {}),
        ...(str(ctx.body.currencyCode) ? { currencyCode: str(ctx.body.currencyCode) } : {}),
        ...(str(ctx.body.paymentTermId) ? { paymentTermId: str(ctx.body.paymentTermId) } : {}),
        ...(/^\d+$/.test(lead) ? { leadDays: Number(lead) } : {}),
        ...(str(ctx.body.notes) ? { notes: str(ctx.body.notes) } : {}),
        lines: doc.lines
          .map((l) => ({
            rfqLineId: l.id,
            unitPrice: str(ctx.body[`p_${l.id}`]).trim(),
            discount: str(ctx.body[`d_${l.id}`]).trim(),
            qtyOffered: str(ctx.body[`q_${l.id}`]).trim(),
          }))
          .filter((l) => l.unitPrice !== '')
          .map((l) => ({
            rfqLineId: l.rfqLineId,
            unitPrice: l.unitPrice,
            ...(l.discount ? { discount: l.discount } : {}),
            ...(l.qtyOffered ? { qtyOffered: l.qtyOffered } : {}),
          })),
      })
    }
    return respond.redirect(`${ctx.url('rfqs.show', { id: doc.id })}?saved=${action}`)
  } catch (error) {
    return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
  }
}

/** Tek tedarikçiye yazılmış, fiyatsız PDF çıktısı */
export async function pdf(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { filename, data } = await ctx.queries.ask(GetRfqPdf, { id: ctx.params.id!, supplierId: ctx.params.supplierId! })
  return { kind: 'download', filename, contentType: 'application/pdf', body: data }
}

async function form(
  ctx: HttpRequestContext,
  doc: RfqDetailDto | undefined,
  values: Values,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const [lookups, canCreate, canAward, canWrite, canPrices] = await Promise.all([
    ctx.queries.ask(GetPurchaseLookups, {}),
    ctx.can('purchase.rfq.create'),
    ctx.can('purchase.rfq.award'),
    ctx.can('purchase.rfq.write-message'),
    ctx.can('purchase.supplier-price.manage'),
  ])
  const s = doc?.status ?? 'draft'
  const editable = canCreate && s === 'draft'
  const biddable = !!doc && canCreate && (s === 'sent' || s === 'bids_received')
  const comparison = doc && doc.bids.length ? await ctx.queries.ask(GetRfqComparison, { id: doc.id }) : null
  const draft = doc && canWrite && (s === 'draft' ? canCreate : s === 'sent' || s === 'bids_received') ? await ctx.queries.ask(GetRfqEmailDraft, { id: doc.id }) : null
  const posted = ctx.params.action === 'email' && !!extra.failure
  const mailTo = new Set(list(ctx.body.mailTo))
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc && canCreate && s === 'draft') actions.push({ text: __('Gönderildi işaretle'), icon: 'ti ti-send', form: 'act-send' })
  if (doc && canCreate && s !== 'awarded' && s !== 'cancelled')
    actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  const suppliers = lookups.suppliers.map((x) => ({ value: x.id, label: x.name, sublabel: x.code }))
  const supplierName = new Map(lookups.suppliers.map((x) => [x.id, x.name]))
  const rows = editable ? [...values.lines, ...Array.from({ length: BLANK_ROWS }, blank)] : values.lines
  const unitName = new Map(lookups.units.map((u) => [u.code, u.name]))
  const qtyText = (qty: string, uomCode: string) => `${trQty(qty)} ${unitName.get(uomCode) ?? uomCode}`
  const first = doc?.lines[0]?.description ?? ''
  const issues = extra.failure ? Object.entries(extra.failure.fields).map((e) => e[1]) : []
  return respond.view(
    'purchase::rfqs/form',
    {
      doc: doc ?? null,
      title: doc && doc.lines.length > 1 ? __('{first} ve {count} kalem', { first, count: doc.lines.length - 1 }) : first || __('Teklif isteği'),
      values,
      rows,
      editRows: editable ? rows : [],
      readRows: editable ? [] : (doc?.lines ?? []).map((l) => ({ name: l.description, qty: trQty(l.qty), unit: unitName.get(l.uomCode) ?? l.uomCode, price: l.estimatedPrice ? trPrice(l.estimatedPrice) : '' })),
      editable,
      biddable,
      awardable: !!doc && canAward && s === 'bids_received',
      actions,
      issues,
      todos: doc ? rfqTodos(doc, { canCreate: !!canCreate, canAward: !!canAward, canEmail: !!draft?.canSend, orderHref: (id) => ctx.url('orders.show', { id }) }) : [],
      canPrices,
      email: draft
        ? {
            canSend: draft.canSend,
            open: posted || s === 'draft',
            subject: posted ? str(ctx.body.subject) : draft.subject,
            body: posted ? str(ctx.body.body) : draft.body,
            suppliers: draft.suppliers.map((x) => ({
              ...x,
              email: posted ? str(ctx.body[`to_${x.supplierId}`]) : x.email,
              // Yeniden gönderimde yalnızca teklif vermeyenler seçili gelir.
              checked: posted ? mailTo.has(x.supplierId) : !x.hasBid && !!x.email,
              pdf: ctx.url('rfqs.pdf', { id: doc!.id, supplierId: x.supplierId }),
            })),
          }
        : null,
      orders: (doc?.orders ?? []).map((o) => ({ ...o, href: ctx.url('orders.show', { id: o.id }), badge: ORDER_STATUS[o.status] ?? { text: o.status, variant: 'neutral' } })),
      badge: doc ? (RFQ_STATUS[doc.status] ?? { text: doc.status, variant: 'neutral' }) : null,
      meta: doc
        ? [
            ...(doc.deadline ? [{ icon: 'ti ti-calendar', text: __('Son teklif {deadline}', { deadline: dmy(doc.deadline) }) }] : []),
            { icon: 'ti ti-building', text: __('{count} tedarikçi', { count: doc.supplierIds.length }) },
            ...(doc.orderNo ? [{ icon: 'ti ti-shopping-cart', text: __('Sipariş {orderNo}', { orderNo: doc.orderNo }) }] : []),
          ]
        : [],
      supplierChoices: suppliers.map((x) => ({ ...x, checked: values.supplierIds.includes(x.value) })),
      bidForms: doc
        ? doc.supplierIds.map((sid) => {
            const bid = doc.bids.find((b) => b.supplierId === sid)
            return {
              supplierId: sid,
              supplierName: supplierName.get(sid) ?? sid,
              received: !!bid,
              currencyCode: bid?.currencyCode ?? doc.currencyCode,
              paymentTermId: bid?.paymentTermId ?? '',
              leadDays: bid?.leadDays === null || bid?.leadDays === undefined ? '' : String(bid.leadDays),
              validUntil: bid?.validUntil ?? '',
              notes: bid?.notes ?? '',
              lines: doc.lines.map((l) => {
                const bl = bid?.lines.find((x) => x.rfqLineId === l.id)
                return {
                  id: l.id,
                  name: l.description,
                  qty: l.qty,
                  qtyText: qtyText(l.qty, l.uomCode),
                  unitPrice: bl?.unitPrice ?? '',
                  discount: bl && bl.discount !== '0' ? bl.discount : '',
                  qtyOffered: bl && bl.qtyOffered !== l.qty ? bl.qtyOffered : '',
                }
              }),
            }
          })
        : [],
      comparison: comparison
        ? {
            bids: comparison.bids.map((b) => ({
              ...b,
              totalText: `${trMoney(b.total)} ${b.currencyCode}`,
              foreign: !b.totalLocal || b.currencyCode !== 'TRY',
              totalLocalText: b.totalLocal ? __('{totalLocal} TL', { totalLocal: trMoney(b.totalLocal) }) : __('Kur yok'),
              lead: b.leadDays === null ? '–' : __('{leadDays} gün', { leadDays: b.leadDays }),
            })),
            lines: comparison.lines.map((l) => ({
              ...l,
              qtyText: qtyText(l.qty, l.uomCode),
              cells: comparison.bids.map((b) => {
                const o = l.offers.find((x) => x.bidId === b.bidId)
                return o
                  ? {
                      bidId: b.bidId,
                      supplierName: b.supplierName,
                      checked: ctx.params.action === 'award' ? str(ctx.body[`w_${l.rfqLineId}`]) === b.bidId : l.lowestBidId === b.bidId,
                      awarded: !!doc?.bids.find((x) => x.id === b.bidId)?.lines.find((x) => x.rfqLineId === l.rfqLineId)?.isAwarded,
                      text: `${trPrice(o.unitPrice)} ${b.currencyCode}`,
                      foreign: b.currencyCode !== 'TRY',
                      local: o.unitPriceLocal ? `${trPrice(o.unitPriceLocal)} TL` : '',
                      lowest: l.lowestBidId === b.bidId,
                      partial: o.qtyOffered !== l.qty ? qtyText(o.qtyOffered, l.uomCode) : '',
                    }
                  : null
              }),
            })),
          }
        : null,
      options: {
        variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
        units: lookups.units.map((u) => ({ value: u.code, label: `${u.code} · ${u.name}` })),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        paymentTerms: lookups.paymentTerms.map((t) => ({ value: t.id, label: t.name })),
      },
      ...extra,
      links: {
        index: ctx.url('rfqs.index'),
        action: doc ? ctx.url('rfqs.update', { id: doc.id }) : ctx.url('rfqs.store'),
        act: (a: string) => (doc ? ctx.url('rfqs.act', { id: doc.id, action: a }) : ''),
        order: doc?.orderId ? ctx.url('orders.show', { id: doc.orderId }) : '',
      },
    },
    status
  )
}
