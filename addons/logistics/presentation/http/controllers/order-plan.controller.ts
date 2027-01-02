/** Nakliye · "Araç ata": kendi aracımız, piyasadan araç ya da hazırlanan bir sefer. */
import { __, dateText, numberLocale } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetOrder, GetPlanChoices, OrderBodyOptions, OrderBoxOptions, OrderLoadTypeOptions, PlanOrder, type OrderDto, type PlanOrderInput } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const FIELDS = ['mode', 'tripId', 'vehicleId', 'driverId', 'carrierId', 'purchaseAmount', 'plate', 'carrierDriverId'] as const
type Values = Partial<Record<(typeof FIELDS)[number], string>>
const num = (v: string, digits = 0) => Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 2 })
const labelOf = (options: ReadonlyArray<{ value: string; label: string }>, value: string | null) => options.find((o) => o.value === value)?.label ?? ''

async function page(ctx: HttpRequestContext, order: OrderDto, values: Values, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const [choices, canCarrier, canOffer] = await Promise.all([ctx.queries.ask(GetPlanChoices, { orderId: order.id }), ctx.can('logistics.carrier.create'), ctx.can('logistics.offer.create')])
  const weight = order.weightKg ? `${num(order.weightKg)} kg` : ''
  return respond.view(
    'logistics::orders/assign',
    {
      record: order,
      values: { mode: 'own', ...values },
      failure,
      choices,
      facts: [
        { label: __('Güzergâh'), value: [order.loadPlace, ...order.stops.map((s) => s.place), order.unloadPlace].join(' - ') },
        { label: __('Yükleme günü'), value: [dateText(order.loadOn), order.loadTime].filter(Boolean).join(' ') },
        { label: __('Yük'), value: [order.cargo, weight, order.pallets ? __('{pallets} palet ya da kap', { pallets: order.pallets }) : ''].filter(Boolean).join(', ') },
        { label: __('Yükleme şekli'), value: labelOf(OrderLoadTypeOptions, order.loadType) },
        { label: __('İstenen kasa'), value: [labelOf(OrderBodyOptions, order.body), labelOf(OrderBoxOptions, order.box)].filter(Boolean).join(', ') || __('Belirtilmedi') },
        { label: __('Müşteriye satış'), value: order.saleAmount ? `${num(order.saleAmount, 2)} TL` : __('Girilmedi') },
      ],
      links: {
        index: ctx.url('orders.index'),
        show: ctx.url('orders.show', { id: order.id }),
        plan: ctx.url('orders.plan', { id: order.id }),
        newCarrier: canCarrier ? ctx.url('carriers.new') : '',
        newOffer: canOffer ? `${ctx.url('offers.new')}?order=${order.id}` : '',
      },
    },
    status
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const order = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  if (order.status !== 'requested' || order.hasLegs) return respond.redirect(ctx.url('orders.show', { id: order.id }))
  return page(ctx, order, {}, null)
}

/** Atama yapılınca sefer açılır; eksik bilgi ve süresi dolan belge orada görünür. */
export async function submit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const order = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const values: Values = Object.fromEntries(FIELDS.map((name) => [name, str(ctx.body[name])]))
  try {
    const planned = await ctx.commands.dispatch(PlanOrder, { id: order.id, version: Number(ctx.body.version) || order.version, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v)) } as PlanOrderInput)
    const canTrip = planned.tripId && (await ctx.can('logistics.trip.read'))
    return respond.redirect(`${canTrip ? ctx.url('trips.show', { id: planned.tripId! }) : ctx.url('orders.show', { id: order.id })}?saved=1`)
  } catch (error) {
    return page(ctx, order, values, formFailure(error), 422)
  }
}
