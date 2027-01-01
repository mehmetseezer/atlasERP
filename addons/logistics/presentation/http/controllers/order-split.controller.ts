/** Nakliye · "Ayaklara böl": yükü başka araca aktarma, iki araca bölme ya da geri döndürme. */
import { __, amountText, dateText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetDepotChoices, GetOrder, SplitOrder, type OrderDto, type SplitOrderInput } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { readGoods } from './order.controller.ts'

const FIELDS = ['mode', 'place', 'address', 'contact', 'on', 'departOn', 'warehouseId', 'weightKg', 'pallets'] as const
type Values = Partial<Record<(typeof FIELDS)[number], string>> & { goods: Array<{ variantId: string; qty: string }> }

const closed = (d: OrderDto) => d.hasLegs || d.status === 'invoiced' || d.status === 'cancelled'

async function page(ctx: HttpRequestContext, order: OrderDto, values: Values, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const choices = await ctx.queries.ask(GetDepotChoices, {})
  const stock = choices !== null
  const depot = stock && !order.depot
  const moving = order.status === 'in_transit'
  const modes = [
    {
      id: 'transfer', show: order.status !== 'delivered', depot, goods: depot ? __('Depoya girecek mal') : '',
      title: moving ? __('Yolda başka araca aktar') : __('Depoya çek ya da başka araca aktar'),
      hint: moving ? __('Araç arızalandıysa ya da yük yolda başka araca geçecekse. Yapılmamış duraklar yeni araca kalır.') : __('Yük önce aktarma yerine gelir, oradan ikinci bir araçla teslim noktalarına gider. Her ayağa ayrı araç verilir.'),
      place: __('Aktarma yeri'), on: __('Oraya varacağı gün'), button: __('Aktarma ayağını aç'), weight: '',
    },
    {
      id: 'share', show: order.status === 'requested', depot: false, goods: order.depot && stock ? __('Yeni araca yüklenecek mal') : '',
      title: __('Yükü iki araca böl'), hint: __('Tek araca sığmayan yükte ikinci aracın alacağı miktarı yazın; kalanı ilk araçta kalır. Üç araç için bir ayağı yeniden bölün.'),
      place: '', on: '', button: __('İki araca böl'), weight: __('Yeni aracın yükü (kg)'),
    },
    {
      id: 'return', show: moving || order.status === 'delivered', depot: stock, goods: stock ? __('Depoya girecek mal') : '',
      title: __('Dönüş yükü aç'), hint: __('Kabul edilmeyen ya da iade edilen yük geri dönecekse. Dönüşün maliyeti işin kârından düşer.'),
      place: __('Döneceği yer'), on: __('Geri alınacağı gün'), button: __('Dönüş ayağını aç'), weight: __('Dönen yük (kg)'),
    },
  ].filter((m) => m.show)
  return respond.view(
    'logistics::orders/split',
    {
      record: order,
      values,
      defaults: { goods: [], on: order.status === 'delivered' ? (order.deliveredOn ?? '') : order.loadOn },
      failure,
      modes,
      options: { warehouse: choices?.warehouses ?? [], product: choices?.products ?? [] },
      facts: [
        { label: __('Güzergâh'), value: [order.loadPlace, ...order.stops.map((s) => s.place), order.unloadPlace].join(' - ') },
        { label: __('Yükleme günü'), value: dateText(order.loadOn) },
        { label: __('Yük'), value: [order.cargo, order.weightKg ? `${amountText(order.weightKg, { min: 0, max: 2 })} kg` : '', order.pallets ? __('{pallets} palet ya da kap', { pallets: order.pallets }) : ''].filter(Boolean).join(', ') },
      ],
      links: { index: ctx.url('orders.index'), show: ctx.url('orders.show', { id: order.id }), submit: ctx.url('orders.split', { id: order.id }) },
    },
    status
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const order = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  if (closed(order)) return respond.redirect(ctx.url('orders.show', { id: order.id }))
  return page(ctx, order, { goods: [] }, null)
}

export async function submit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const order = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const values: Values = { ...Object.fromEntries(FIELDS.map((name) => [name, str(ctx.body[name])])), goods: readGoods(ctx) }
  const { goods, pallets, ...rest } = values
  try {
    const leg = await ctx.commands.dispatch(SplitOrder, {
      id: order.id,
      version: Number(ctx.body.version) || order.version,
      ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)),
      ...(pallets ? { pallets: Number(pallets) } : {}),
      ...(goods.length ? { goods } : {}),
    } as unknown as SplitOrderInput)
    return respond.redirect(`${ctx.url('orders.show', { id: leg.parentId! })}?saved=1`)
  } catch (error) {
    return page(ctx, order, values, formFailure(error), 422)
  }
}
