/** Şoförün oturumsuz açtığı sefer sayfası (ADR-0042). Fiyat ve müşteri adı bu sayfaya verilmez. */
import { __, dateTimeText, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { DeliveryResultOptions, GetDriverPage, ReportFromDriver, type DriverReport } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { routeScreen } from '../route-screen.ts'

const FIELDS = ['orderId', 'deliveredTo', 'plate', 'trailerPlate', 'driverName', 'driverPhone', 'nationalId', 'note', 'stop', 'result', 'lat', 'lng'] as const
const DONE = translated({
  details: 'Araç ve şoför bilgisi firmaya ulaştı.',
  depart: 'Yola çıktığınız bildirildi. İyi yolculuklar.',
  load: 'Yükü aldığınız bildirildi.',
  stop: 'Durak bildirildi.',
  deliver: 'Teslimat bildirildi.',
  problem: 'Mesajınız firmaya ulaştı.',
  position: 'Konumunuz firmaya ulaştı.',
} as const)
const isAction = (v: string): v is DriverReport['action'] => Object.hasOwn(DONE, v)

async function page(ctx: HttpRequestContext, extra: { values?: Record<string, string>; failure?: FormFailure; done?: string }, status?: number): Promise<HttpResponse> {
  const trip = await ctx.queries.ask(GetDriverPage, { id: ctx.linkedId! })
  const open = trip.status === 'planned' || trip.status === 'on_road'
  return respond.view(
    'logistics::driver',
    {
      trip,
      route: routeScreen(trip.route),
      title: __('Sefer {number}', { number: trip.number }),
      // Aracını henüz bildirmemiş nakliyeci önce araç bilgisini yazar.
      askDetails: trip.external && trip.status === 'planned',
      canDepart: trip.status === 'planned' && trip.orders.length > 0 && (!trip.external || trip.plate !== ''),
      open,
      shareTexts: { denied: __('Konum alınamadı. Telefonunuzun ayarlarından bu sayfaya konum izni verin.'), waiting: __('Konum alınıyor…') },
      shareText: trip.status === 'on_road' ? (trip.positionAt ? __('Son paylaşım: {at}', { at: dateTimeText(trip.positionAt) }) : __('Henüz konum paylaşmadınız.')) : '',
      orders: trip.orders.map((o) => ({
        ...o,
        canLoad: trip.status === 'on_road' && o.status === 'planned',
        openStops: o.status === 'in_transit' ? o.stops.map((s, index) => ({ ...s, index, text: s.kind === 'load' ? __('{place} durağında yükledim', { place: s.place }) : __('{place} durağında indirdim', { place: s.place }) })).filter((s) => !s.done) : [],
        doneStops: o.stops.filter((s) => s.done).map((s) => s.place).join(', '),
        canDeliver: o.status === 'in_transit',
        delivered: o.status === 'delivered' || o.status === 'invoiced',
        facts: [
          { label: __('Yük'), value: o.cargo },
          { label: __('Yükleme'), value: [o.load, o.loadAt].filter(Boolean).join(' · ') },
          ...(o.loadContact ? [{ label: __('Yüklemedeki yetkili'), value: o.loadContact }] : []),
          { label: __('Teslim'), value: [o.unload, o.unloadAt].filter(Boolean).join(' · ') },
          ...(o.receiver || o.receiverPhone ? [{ label: __('Alıcı'), value: [o.receiver, o.receiverPhone].filter(Boolean).join(', ') }] : []),
        ],
      })),
      results: DeliveryResultOptions,
      values: {},
      failure: null,
      done: '',
      action: ctx.url('driver.report', { token: ctx.params.token! }),
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx, {})

export async function report(ctx: HttpRequestContext): Promise<HttpResponse> {
  const action = str(ctx.body.action)
  const values = Object.fromEntries(FIELDS.map((name) => [name, str(ctx.body[name])]))
  if (!isAction(action)) return page(ctx, {})
  try {
    await ctx.commands.dispatch(ReportFromDriver, { tripId: ctx.linkedId!, action, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v)), ...(values.stop ? { stop: Number(values.stop) } : {}) })
  } catch (error) {
    return page(ctx, { values: { ...values, action }, failure: formFailure(error) }, 422)
  }
  return page(ctx, { done: DONE[action] })
}
