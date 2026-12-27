/** Üretim · Çalışma alanı: bugünkü, geciken ve eksik malzemeli iş emirleri, iş merkezi doluluğu. */
import { AuthorizationError, __, translated, dateText, numberLocale } from '@atlas/kernel'
import { respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CountMrpSuggestions, GetMrpRun, GetProductionOverview, ListWorkOrderLinkChoices, WorkOrderMachine, WorkcenterMachine, type WorkOrderDto } from '../../../contracts/index.ts'
// atlas:imports

const MAX_ROWS = 10
interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const LINKS = translated([
  {
    title: 'Planlama',
    links: [
      ['Planlama tahtası', 'planning-board.show', 'work-order.read'],
      ['İhtiyaç planlaması', 'mrp-runs.index', 'mrp.read'],
      ['Planlama önerileri', 'mrp-suggestions.index', 'mrp.read'],
      ['İhtiyaç profili', 'mrp-profile.show', 'mrp.read'],
      ['Satış tahminleri', 'forecasts.index', 'forecast.read'],
      ['Planlama kuralları', 'planning-rules.index', 'planning-rule.read'],
    ],
  },
  { title: 'Uygulama', links: [['Atölye ekranı', 'shopfloor.show', 'shopfloor.operate'], ['İş emirleri', 'work-orders.index', 'work-order.read'], ['Fason işler', 'subcontract-jobs.index', 'work-order.read'], ['İş emri panosu', 'work-orders.board', 'work-order.read'], ['Üretim takvimi', 'work-orders.calendar', 'work-order.read']] },
  { title: 'Ana veriler', links: [['Ürün reçeteleri', 'boms.index', 'bom.read'], ['Rotalar', 'routings.index', 'routing.read'], ['İş merkezleri', 'workcenters.index', 'workcenter.read'], ['Operatörler', 'operators.index', 'operator.read']] },
] as const)

async function productNames(ctx: HttpRequestContext): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'productVariant' })).map((o) => [o.value, o.label]))
  } catch (error) {
    if (error instanceof AuthorizationError) return new Map()
    throw error
  }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('manufacturing.mrp.read')) {
    const [run, counts] = await Promise.all([ctx.queries.ask(GetMrpRun, {}), ctx.queries.ask(CountMrpSuggestions, {})])
    const href = ctx.url('mrp-suggestions.index')
    tiles.push({ title: __('Bekleyen planlama önerisi'), value: String(counts.planned + counts.actions), icon: 'ti ti-bulb', href })
    if (run?.lateCount) tiles.push({ title: __('Planda geciken sipariş'), value: String(run.lateCount), icon: 'ti ti-alert-triangle', href: ctx.url('mrp-runs.show', { id: run.id }), color: 'danger' })
  }
  // atlas:tiles
  const groups = (
    await Promise.all(
      LINKS.map(async (group) => ({
        title: group.title,
        links: (await Promise.all(group.links.map(async ([label, route, permission]) => ((await ctx.can(`manufacturing.${permission}`)) ? [{ label, href: ctx.url(route) }] : [])))).flat(),
      }))
    )
  )
  const sideLinks = [...groups, { title: __('Kayıtlar'), links }].filter((g) => g.links.length)
  if (!(await ctx.can('manufacturing.work-order.read'))) return respond.view('manufacturing::workspace', { tiles, sections: [], load: [], sideLinks })

  const [overview, names] = await Promise.all([ctx.queries.ask(GetProductionOverview, {}), productNames(ctx)])
  const href = ctx.url('work-orders.index')
  const row = (d: WorkOrderDto) => ({
    href: ctx.url('work-orders.show', { id: d.id }),
    number: d.number,
    product: names.get(d.variantId) ?? '',
    qty: `${Number(d.qtyProduced ?? 0).toLocaleString(numberLocale())} / ${Number(d.qtyPlanned).toLocaleString(numberLocale())}`,
    due: d.plannedEnd ? dateText(d.plannedEnd) : '',
    badge: { text: WorkOrderMachine.states.find((s) => s.id === d.status)?.label ?? d.status, variant: stateTone(WorkOrderMachine, d.status) },
  })
  const { today, late, missing, load } = overview
  return respond.view('manufacturing::workspace', {
    charts: (await ctx.can('manufacturing.work-order.report')) ? ctx.url('work-orders.report-summary') : '',
    tiles: [
      { title: __('Bugünkü iş emirleri'), value: String(today.length), icon: 'ti ti-clipboard-check', href },
      { title: __('Geciken iş emirleri'), value: String(late.length), icon: 'ti ti-clock', href, ...(late.length ? { color: 'danger' } : {}) },
      { title: __('Eksik malzemeli'), value: String(missing.length), icon: 'ti ti-package', href, ...(missing.length ? { color: 'warning' } : {}) },
      ...tiles,
    ],
    sections: [
      { title: __('Eksik malzemeli iş emirleri'), rows: missing.slice(0, MAX_ROWS).map(row) },
      { title: __('Geciken iş emirleri'), rows: late.slice(0, MAX_ROWS).map(row) },
      { title: __('Bugünkü iş emirleri'), rows: today.slice(0, MAX_ROWS).map(row) },
    ].filter((s) => s.rows.length),
    load: load.map((w) => ({
      name: w.name,
      badge: { text: WorkcenterMachine.states.find((s) => s.id === w.status)?.label ?? w.status, variant: stateTone(WorkcenterMachine, w.status) },
      hours: Number(w.hours).toLocaleString(numberLocale(), { maximumFractionDigits: 1 }),
      days: w.days === null ? '' : Number(w.days).toLocaleString(numberLocale(), { maximumFractionDigits: 1 }),
    })),
    sideLinks,
  })
}
