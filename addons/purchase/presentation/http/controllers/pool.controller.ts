/** Satın alınacaklar (ADR-0072): onaylı taleplerin açık satırları; seçilenler siparişe ya da teklif isteğine döner. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPurchaseLookups, GetPurchaseOrder, ListRequisitionPool, OrderPoolLines, type PoolLineDto } from '../../../contracts/index.ts'
import { dmy, formFailure, ids, list, str, trPrice, trQty, type FormFailure } from '../form-errors.ts'

interface Extra {
  failure?: FormFailure
  errors?: Record<string, string>
  opened?: ReadonlyArray<{ id: string; number: string; supplierId: string }>
}

const offerText = (o: PoolLineDto['offers'][number]) =>
  [`${trPrice(o.unitPrice)} ${o.currencyCode}`, o.leadDays === null ? '' : __('{days} günde', { days: o.leadDays }), o.source === 'agreement' ? __('sözleşme') : '', o.isPreferred ? __('tercihli') : ''].filter(Boolean).join(' · ')

async function page(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const [lines, lookups, canRfq] = await Promise.all([ctx.queries.ask(ListRequisitionPool, {}), ctx.queries.ask(GetPurchaseLookups, {}), ctx.can('purchase.rfq.create')])
  const today = localDate(new Date())
  const posted = status === 422
  const chosen = new Set(list(ctx.body.lines))
  const unit = new Map(lookups.units.map((u) => [u.code, u.name]))
  const warehouse = new Map(lookups.warehouses.map((w) => [w.id, w.name]))
  const supplierName = new Map(lookups.suppliers.map((s) => [s.id, s.name]))
  return respond.view(
    'purchase::pool',
    {
      rows: lines.map((l) => {
        const offered = new Set(l.offers.map((o) => o.supplierId))
        return {
          id: l.lineId,
          name: l.description,
          code: l.variantCode,
          catalog: !!l.variantId,
          qty: `${trQty(l.qty)} ${unit.get(l.uomCode) ?? l.uomCode}`,
          needed: dmy(l.neededBy),
          late: !!l.neededBy && l.neededBy < today,
          who: [l.requestedByName, l.department].filter(Boolean).join(', '),
          reason: l.reason,
          warehouse: l.warehouseId ? (warehouse.get(l.warehouseId) ?? '') : '',
          number: l.requisitionNo,
          href: ctx.url('requisitions.show', { id: l.requisitionId }),
          rfq: l.rfq ? { number: l.rfq.number, href: ctx.url('rfqs.show', { id: l.rfq.id }) } : null,
          checked: posted && chosen.has(l.lineId),
          supplierId: posted ? str(ctx.body[`s_${l.lineId}`]) : (l.supplierId ?? ''),
          variantId: str(ctx.body[`v_${l.lineId}`]),
          error: extra.errors?.[l.lineId] ?? '',
          // Fiyatı bilinen tedarikçiler ucuzdan pahalıya en üsttedir.
          suppliers: [
            ...l.offers.map((o) => ({ value: o.supplierId, label: o.supplierName, sublabel: offerText(o) })),
            ...lookups.suppliers.filter((s) => !offered.has(s.id)).map((s) => ({ value: s.id, label: s.name, sublabel: s.code })),
          ],
          best: l.offers[0] ? `${l.offers[0].supplierName}: ${offerText(l.offers[0])}` : '',
        }
      }),
      variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
      selectable: lines.some((l) => !l.rfq),
      canRfq,
      failure: extra.failure ?? null,
      opened: (extra.opened ?? []).map((o) => ({ number: o.number, supplier: supplierName.get(o.supplierId) ?? '', href: ctx.url('orders.show', { id: o.id }) })),
      links: { order: ctx.url('pool.order'), rfq: ctx.url('pool.rfq') },
    },
    status
  )
}

/** Siparişe çevirince buraya dönülür; açılan taslaklar listenin üstünde gösterilir. */
export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const opened = ids(ctx.query.opened).slice(0, 50)
  return page(ctx, { opened: await Promise.all(opened.map((id) => ctx.queries.ask(GetPurchaseOrder, { id }))) })
}

const nothing = (): Extra => ({ failure: { message: __('Önce satırları seçin.'), fields: {} } })

export async function order(ctx: HttpRequestContext): Promise<HttpResponse> {
  const chosen = list(ctx.body.lines)
  if (!chosen.length) return page(ctx, nothing(), 422)
  try {
    const { orders } = await ctx.commands.dispatch(OrderPoolLines, {
      lines: chosen.map((lineId) => ({ lineId, supplierId: str(ctx.body[`s_${lineId}`]), ...(str(ctx.body[`v_${lineId}`]) ? { variantId: str(ctx.body[`v_${lineId}`]) } : {}) })),
    })
    if (orders.length === 1) return respond.redirect(`${ctx.url('orders.show', { id: orders[0]!.id })}?saved=pool`)
    return respond.redirect(`${ctx.url('pool.index')}?opened=${orders.map((o) => o.id).join(',')}`)
  } catch (error) {
    const failure = formFailure(error)
    const errors: Record<string, string> = {}
    for (const [path, message] of Object.entries(failure.fields)) {
      const id = chosen[Number(/^lines\.(\d+)\./.exec(path)?.[1])]
      if (id) errors[id] = message
    }
    return page(ctx, { failure, errors }, 422)
  }
}

/** Seçilen satırlarla yeni teklif isteği formu açılır; kayıt orada yapılır. */
export async function rfq(ctx: HttpRequestContext): Promise<HttpResponse> {
  const chosen = list(ctx.body.lines)
  if (!chosen.length) return page(ctx, nothing(), 422)
  return respond.redirect(`${ctx.url('rfqs.new')}?lines=${chosen.join(',')}`)
}
