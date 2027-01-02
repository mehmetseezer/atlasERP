/** Nakliye · Saha işleri (ADR-0079): taşıma belgeleri, müşteri takip sayfası, U-ETDS kaydı, nakliyeci karnesi ve hasarın yansıtılması. */
import { __, amountText, dateText, dateTimeText, numberLocale, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CloseOrderTracking, GetClaim, GetDeliveryNotePdf, GetOrder, GetTrackingPage, GetTrip, GetTripInstructionPdf, ListCarrierScores, OpenOrderTracking, RechargeClaim, RecordTripUetds, type OrderStatus, type PrintedFileDto } from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'
import { positionUrl } from '../route-screen.ts'
import * as claim from './claim.controller.ts'
import * as order from './order.controller.ts'
import * as trip from './trip.controller.ts'

const download = ({ filename, data }: PrintedFileDto): HttpResponse => ({ kind: 'download', filename, contentType: 'application/pdf', body: data })
export const instruction = async (ctx: HttpRequestContext) => download(await ctx.queries.ask(GetTripInstructionPdf, { id: ctx.params.id! }))
export const deliveryNote = async (ctx: HttpRequestContext) => download(await ctx.queries.ask(GetDeliveryNotePdf, { id: ctx.params.id! }))

export const setTracking = (open: boolean) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(open ? OpenOrderTracking : CloseOrderTracking, { id })
    return respond.redirect(`${ctx.url('orders.show', { id })}?saved=1`)
  } catch (error) {
    return order.failed(ctx, await ctx.queries.ask(GetOrder, { id }), formFailure(error))
  }
}

export async function uetds(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(RecordTripUetds, { id: record.id, version: Number(ctx.body.version) || record.version, number: str(ctx.body.number) })
    return respond.redirect(`${ctx.url('trips.show', { id: record.id })}?saved=1`)
  } catch (error) {
    return trip.failed(ctx, record, formFailure(error))
  }
}

export async function recharge(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(RechargeClaim, { id: record.id, version: Number(ctx.body.version) || record.version })
    return respond.redirect(`${ctx.url('claims.show', { id: record.id })}?saved=1`)
  } catch (error) {
    return claim.failed(ctx, record, formFailure(error))
  }
}

const TRACKING = translated({
  requested: ['Hazırlanıyor', 'neutral'],
  planned: ['Araç hazır', 'info'],
  in_transit: ['Yolda', 'warning'],
  delivered: ['Teslim edildi', 'success'],
  invoiced: ['Teslim edildi', 'success'],
  cancelled: ['İptal', 'danger'],
} as const satisfies Record<OrderStatus, readonly [string, string]>)

/** Müşterinin oturumsuz açtığı sayfa */
export async function track(ctx: HttpRequestContext): Promise<HttpResponse> {
  const page = await ctx.queries.ask(GetTrackingPage, { id: ctx.linkedId! })
  const [text, variant] = TRACKING[page.status]
  return respond.view('logistics::tracking', {
    title: __('Yük takibi {number}', { number: page.number }),
    badge: { text, variant },
    facts: [
      ...(page.customerRef ? [{ label: __('Referansınız'), value: page.customerRef }] : []),
      { label: __('Yük'), value: page.cargo },
      { label: __('Yükleme günü'), value: dateText(page.loadOn) },
      ...(page.unloadOn ? [{ label: __('Planlanan teslim'), value: dateText(page.unloadOn) }] : []),
      ...(page.plates.length ? [{ label: __('Araç'), value: page.plates.join(', ') }] : []),
      ...(page.position ? [{ label: __('Son konum'), value: dateTimeText(page.position.at) }] : []),
    ],
    points: page.points.map((p) => ({
      icon: p.doneOn === null ? 'ti ti-clock' : 'ti ti-circle-check',
      title: `${p.kind === 'load' ? __('Yükleme') : __('Teslim')} · ${p.place}`,
      time: p.doneOn ? dateText(p.doneOn) : '',
      text: p.doneOn === null ? __('Bekleniyor') : [__('Tamamlandı'), p.to && __('teslim alan {name}', { name: p.to })].filter(Boolean).join(', '),
    })),
    mapUrl: page.position ? positionUrl(page.position) : '',
  })
}

/** Nakliyeciler, seçilen dönemdeki seferleriyle */
export async function scorecard(ctx: HttpRequestContext): Promise<HttpResponse> {
  const date = (name: string) => (typeof ctx.query[name] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.query[name]) ? ctx.query[name] : '')
  const [from, to] = [date('from'), date('to')]
  const rows = await ctx.queries.ask(ListCarrierScores, { ...(from ? { from } : {}), ...(to ? { to } : {}) })
  const int = (n: number) => n.toLocaleString(numberLocale())
  return respond.view('logistics::carriers/scorecard', {
    values: { from, to },
    rows: rows.map((r) => ({
      href: ctx.url('carriers.show', { id: r.carrierId }),
      name: r.name,
      cells: [int(r.trips), int(r.deliveries), r.onTimePercent === null ? '–' : `%${r.onTimePercent}`, int(r.problems), int(r.claims), amountText(r.freight), dateText(r.lastTripOn)],
    })),
    links: { action: ctx.url('carriers.scorecard'), index: ctx.url('carriers.index') },
  })
}
