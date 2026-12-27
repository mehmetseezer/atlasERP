/** Üretim · Atölye ekranı: dokunmatik iş listesi ve iş emri; işlemler iş emri ekranıyla aynı komutlardır (ADR-0019). */
import { __, dateText, numberLocale } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetShopfloor, GetShopfloorOperator, GetWorkOrder, ResolveShopfloorScan, type ShopfloorOperatorDto, type WorkOrderDto } from '../../../contracts/index.ts'
import { str, type FormFailure } from '../form-errors.ts'
import { shopfloorFailure, type ReadShopfloorCommand } from './shopfloor.controller.ts'
import { OPERATION, productionView, type ProductionValues } from './work-order-production.view.ts'

const ID = /^[A-Za-z0-9-]{1,64}$/
const num = (v: string) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 3 })
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')

/** Operatör ve iş merkezi adreste taşınır: ekran yenilense de seçim kalır, çıkışta adresten düşer. */
interface Station {
  readonly operator?: string
  readonly workcenter?: string
}
function stationOf(ctx: HttpRequestContext): Station {
  const pick = (key: 'operator' | 'workcenter') => {
    const value = str(ctx.query[key])
    return ID.test(value) ? { [key]: value } : {}
  }
  return { ...pick('operator'), ...pick('workcenter') }
}
const withStation = (path: string, station: Station, extra: Record<string, string> = {}) => {
  const query = new URLSearchParams({ ...station, ...extra }).toString()
  return query ? `${path}?${query}` : path
}

async function shell(ctx: HttpRequestContext, station: Station) {
  const floor = await ctx.queries.ask(GetShopfloor, station.workcenter ? { workcenterId: station.workcenter } : {})
  const operator: ShopfloorOperatorDto | null = station.operator ? await ctx.queries.ask(GetShopfloorOperator, { id: station.operator }) : null
  const { operator: _signedOut, ...anonymous } = station
  return {
    floor,
    operator,
    /** Kart isteyen ekranda operatör tanınmadan iş gösterilmez */
    locked: floor.signIn === 'badge' && !operator,
    links: {
      list: withStation(ctx.url('shopfloor.show'), station),
      scan: withStation(ctx.url('shopfloor.scan'), station),
      signOut: withStation(ctx.url('shopfloor.show'), anonymous),
      exit: ctx.url('workspace.index'),
    },
  }
}

export async function list(ctx: HttpRequestContext): Promise<HttpResponse> {
  const station = stationOf(ctx)
  const { floor, ...view } = await shell(ctx, station)
  return respond.view('manufacturing::shopfloor/list', {
    ...view,
    order: '',
    signIn: floor.signIn,
    unknown: str(ctx.query.unknown),
    workcenters: [{ id: '', name: __('Tümü') }, ...floor.workcenters].map((w) => {
      const { workcenter: _current, ...rest } = station
      return { name: w.name, active: (station.workcenter ?? '') === w.id, href: withStation(ctx.url('shopfloor.show'), { ...rest, ...(w.id ? { workcenter: w.id } : {}) }) }
    }),
    jobs: view.locked
      ? []
      : floor.jobs.map((j) => ({
          ...j,
          qty: `${num(j.qtyPlanned)} ${j.uomCode}`.trim(),
          due: dmy(j.plannedEnd),
          badge: OPERATION[j.status],
          href: withStation(ctx.url('shopfloor.job', { id: j.workOrderId }), station),
        })),
  })
}

async function render(ctx: HttpRequestContext, record: WorkOrderDto, extra: { failure?: FormFailure; given?: ProductionValues } = {}): Promise<HttpResponse> {
  const station = stationOf(ctx)
  const { floor, ...view } = await shell(ctx, station)
  if (view.locked) return respond.redirect(view.links.list)
  const production = await productionView(ctx, record, extra.given)
  const url = (name: string) => withStation(ctx.url(`shopfloor.${name}`, { id: record.id }), station)
  return respond.view(
    'manufacturing::shopfloor/job',
    {
      ...view,
      order: record.id,
      signIn: floor.signIn,
      unknown: str(ctx.query.unknown),
      record,
      productName: production.productName,
      due: dmy(record.plannedEnd),
      progress: `${num(record.qtyProduced ?? '0')} / ${num(record.qtyPlanned)} ${production.uomCode}`.trim(),
      production: { ...production, links: { operation: url('operation'), consume: url('consume'), report: url('report-output') } },
      /** Okutulan malzemenin miktar kutusu odaklanır */
      focus: str(ctx.query.material),
      saved: ctx.query.saved === '1' ? __('İşlem kaydedildi.') : '',
      failure: extra.failure,
    },
    extra.failure ? 422 : 200
  )
}

export const job = async (ctx: HttpRequestContext) => render(ctx, await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! }))

export const act = (read: ReadShopfloorCommand) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const station = stationOf(ctx)
  const { locked, links, operator } = await shell(ctx, station)
  if (locked) return respond.redirect(links.list)
  const command = read(ctx, operator?.id)
  try {
    const after = await command.run()
    const open = after.status === 'released' || after.status === 'in_progress'
    return respond.redirect(open ? withStation(ctx.url('shopfloor.job', { id: after.id }), station, { saved: '1' }) : links.list)
  } catch (error) {
    const { fields, message } = shopfloorFailure(error)
    // Dokunmatik ekranda alan hataları da üstteki tek mesajda okunur.
    const failure = { fields, message: Object.values(fields).length ? `${[...new Set(Object.values(fields))].join('; ')}.` : message }
    return render(ctx, await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! }), { failure, given: command.given })
  }
}

/** Okutulan kod: kart operatörü tanıtır, iş emri numarası iş emrini açar, malzeme açık iş emrindeki satırını bulur. */
export async function scan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const station = stationOf(ctx)
  const code = str(ctx.body.code).trim().slice(0, 200)
  const order = ID.test(str(ctx.body.order)) ? str(ctx.body.order) : ''
  const page = (next: Station, extra: Record<string, string> = {}, id = order) => respond.redirect(withStation(id ? ctx.url('shopfloor.job', { id }) : ctx.url('shopfloor.show'), next, extra))
  if (!code) return page(station)
  const found = await ctx.queries.ask(ResolveShopfloorScan, { code, ...(order ? { workOrderId: order } : {}) })
  if (!found) return page(station, { unknown: code })
  if (found.kind === 'operator') return page({ ...station, operator: found.operator.id })
  if (found.kind === 'work-order') return page(station, {}, found.workOrderId)
  return page(station, { material: found.materialId })
}
