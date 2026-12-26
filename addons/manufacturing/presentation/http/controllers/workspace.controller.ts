/** Üretim · Çalışma alanı: bugünkü, geciken ve eksik malzemeli iş emirleri, iş merkezi doluluğu. */
import { AuthorizationError } from '@atlas/kernel'
import { respond, stateTone, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { CountMrpSuggestions, GetMrpRun, GetProductionOverview, ListWorkOrderLinkChoices, WorkOrderMachine, WorkcenterMachine, type WorkOrderDto } from '../../../contracts/index.ts'
// atlas:imports

const LINKS = [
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
] as const

async function productNames(ctx: HttpRequestContext): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'productVariant' })).map((o) => [o.value, o.label]))
  } catch (error) {
    if (error instanceof AuthorizationError) return new Map()
    throw error
  }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('manufacturing.mrp.read')) {
    const [run, counts] = await Promise.all([ctx.queries.ask(GetMrpRun, {}), ctx.queries.ask(CountMrpSuggestions, {})])
    const href = ctx.url('mrp-suggestions.index')
    tiles.push({ title: 'Bekleyen planlama önerisi', value: String(counts.planned + counts.actions), icon: 'ti ti-bulb', href })
    if (run?.lateCount) tiles.push({ title: 'Planda geciken sipariş', value: String(run.lateCount), icon: 'ti ti-alert-triangle', href: ctx.url('mrp-runs.show', { id: run.id }), color: 'danger' })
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
  const sideLinks = [...groups, { title: 'Kayıtlar', links }].filter((g) => g.links.length)
  if (!(await ctx.can('manufacturing.work-order.read'))) return respond.view('manufacturing::workspace', { workspace: { title: 'Üretim', tiles, links: sideLinks } })

  const [overview, names] = await Promise.all([ctx.queries.ask(GetProductionOverview, {}), productNames(ctx)])
  const href = ctx.url('work-orders.index')
  const row = (d: WorkOrderDto) => ({
    href: ctx.url('work-orders.show', { id: d.id }),
    cells: [
      d.number,
      names.get(d.variantId) ?? '',
      `${Number(d.qtyProduced ?? 0).toLocaleString('tr-TR')} / ${Number(d.qtyPlanned).toLocaleString('tr-TR')}`,
      d.plannedEnd ? d.plannedEnd.split('-').reverse().join('.') : '',
      { text: WorkOrderMachine.states.find((s) => s.id === d.status)?.label ?? d.status, badge: stateTone(WorkOrderMachine, d.status) },
    ],
  })
  const heads = ['İş emri', 'Mamul', '#Üretilen / planlanan', 'Termin', 'Durum']
  const number = (value: string) => Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 1 })
  const { today, late, missing, load } = overview
  return respond.view('manufacturing::workspace', {
    workspace: {
      title: 'Üretim',
      groups: [
        {
          caption: 'Kayıt',
          items: (await ctx.can('manufacturing.work-order.create')) ? [{ text: 'Yeni iş emri', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('work-orders.new') }] : [],
        },
      ],
      tiles: [
        { title: 'Eksik malzemeli', value: String(missing.length), icon: 'ti ti-package', href: '#missing', ...(missing.length ? { color: 'warning' } : {}) },
        { title: 'Geciken iş emirleri', value: String(late.length), icon: 'ti ti-clock', href: '#late', ...(late.length ? { color: 'danger' } : {}) },
        { title: 'Bugünkü iş emirleri', value: String(today.length), icon: 'ti ti-clipboard-check', href: '#today' },
        ...tiles,
      ],
      lists: [
        workspaceList('missing', 'Eksik malzemeli iş emirleri', heads, missing, row, { more: href, empty: 'Malzemesi eksik iş emri yok.' }),
        workspaceList('late', 'Geciken iş emirleri', heads, late, row, { more: href, empty: 'Geciken iş emri yok.' }),
        workspaceList('today', 'Bugünkü iş emirleri', heads, today, row, { more: href, empty: 'Bugün için planlanmış iş emri yok.' }),
        workspaceList(
          'load',
          'İş merkezi doluluğu',
          ['İş merkezi', 'Durum', '#Bekleyen iş (saat)', '#Bekleyen iş (gün)'],
          load,
          (w) => ({
            cells: [w.name, { text: WorkcenterMachine.states.find((s) => s.id === w.status)?.label ?? w.status, badge: stateTone(WorkcenterMachine, w.status) }, number(w.hours), w.days === null ? '' : number(w.days)],
          }),
          { empty: 'Tanımlı iş merkezi yok.' }
        ),
      ],
      charts: (await ctx.can('manufacturing.work-order.report')) ? ctx.url('work-orders.report-summary') : [],
      links: sideLinks,
    },
  })
}
