/** Filo · Çalışma alanı: süresi yaklaşan yasal takipler, zamanı gelen servisler, bu ayın yakıtı ve bekleyen ekstre satırları. */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetFleetOverview, RunFleetDaily, type AttentionDto } from '../../../contracts/index.ts'
// atlas:imports

const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const int = (n: number) => n.toLocaleString('tr-TR')

function remaining({ daysLeft, kmLeft }: AttentionDto): string {
  const days = daysLeft === null ? '' : daysLeft < 0 ? `${int(-daysLeft)} gün geçti` : daysLeft === 0 ? 'bugün' : `${int(daysLeft)} gün`
  const km = kmLeft === null ? '' : kmLeft < 0 ? `${int(-kmLeft)} km geçti` : `${int(kmLeft)} km`
  return [days, km].filter(Boolean).join(', ')
}
const late = (a: AttentionDto) => (a.daysLeft !== null && a.daysLeft < 0) || (a.kmLeft !== null && a.kmLeft < 0)
const list = (ctx: HttpRequestContext, id: string, label: string, head: string, items: readonly AttentionDto[] | null, route: string, empty: string) =>
  items
    ? [
        workspaceList(
          id,
          label,
          ['Araç', 'Tür', head, 'Kalan'],
          items,
          (a) => ({ href: ctx.url(`${route}.show`, { id: a.id }), cells: [a.plate, a.label, dmy(a.date), { text: remaining(a), badge: late(a) ? 'danger' : 'warning' }] }),
          { more: ctx.url(`${route}.index`), empty }
        ),
      ]
    : []

const LINKS = [
  ['vehicle', 'vehicles.index', 'Araçlar'],
  ['driver', 'drivers.index', 'Sürücüler'],
  ['assignment', 'assignments.index', 'Sürücü atamaları'],
  ['odometer-log', 'odometer-logs.index', 'Km okumaları'],
  ['fuel-log', 'fuel-logs.index', 'Yakıt kayıtları'],
  ['card-line', 'card-lines.index', 'Yakıt kartı ekstresi'],
  ['compliance', 'compliances.calendar', 'Yasal takip takvimi'],
  ['service', 'services.index', 'Servisler'],
  ['incident', 'incidents.index', 'Hasar ve cezalar'],
  ['report', 'reports.index', 'Filo raporları'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const data = await ctx.queries.ask(GetFleetOverview, {})
  const tiles: WorkspaceTile[] = []
  const links: Array<{ label: string; href: string }> = []
  const allowed = await Promise.all(LINKS.map(([entity]) => ctx.can(`fleet.${entity}.read`)))
  LINKS.forEach(([, route, label], i) => allowed[i] && links.push({ label, href: ctx.url(route) }))
  if (data.vehicles) {
    const href = ctx.url('vehicles.index')
    tiles.push({ title: 'Kullanımdaki araç', value: int(data.vehicles.active), icon: 'ti ti-car', href })
    if (data.vehicles.inService) tiles.push({ title: 'Serviste', value: int(data.vehicles.inService), icon: 'ti ti-tool', href, color: 'amber' })
  }
  if (data.compliance) {
    const expired = data.compliance.filter(late).length
    const href = '#compliance'
    tiles.push({ title: 'Süresi yaklaşan takip', value: int(data.compliance.length - expired), icon: 'ti ti-shield-check', href, ...(data.compliance.length > expired ? { color: 'amber' } : {}) })
    tiles.push({ title: 'Süresi geçen takip', value: int(expired), icon: 'ti ti-shield-x', href, ...(expired ? { color: 'rose' } : {}) })
  }
  if (data.services) tiles.push({ title: 'Servisi gelen', value: int(data.services.length), icon: 'ti ti-calendar-time', href: '#services', ...(data.services.length ? { color: 'amber' } : {}) })
  if (data.fuelThisMonth !== null) tiles.push({ title: 'Bu ay yakıt (TL)', value: Number(data.fuelThisMonth).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), icon: 'ti ti-gas-station', href: ctx.url('fuel-logs.index') })
  if (data.pendingCardLines !== null) tiles.push({ title: 'Eşleşme bekleyen ekstre satırı', value: int(data.pendingCardLines), icon: 'ti ti-credit-card', href: ctx.url('card-lines.index'), ...(data.pendingCardLines ? { color: 'amber' } : {}) })
  // atlas:tiles
  const runUrl = (await ctx.can('fleet.compliance.run')) ? ctx.url('daily.run') : ''
  return respond.view('fleet::workspace', {
    saved: ctx.query.ran === '1' ? 'Hatırlatmalar çalıştırıldı.' : '',
    runUrl,
    workspace: {
      title: 'Filo',
      groups: [
        {
          caption: 'İşlem',
          items: [
            ...((await ctx.can('fleet.fuel-log.create')) ? [{ text: 'Yakıt kaydı', icon: 'ti ti-gas-station', variant: 'primary', href: ctx.url('fuel-logs.new') }] : []),
            ...(runUrl ? [{ text: 'Hatırlatmaları çalıştır', icon: 'ti ti-bell', type: 'submit', form: 'daily-form' }] : []),
          ],
        },
      ],
      tiles,
      lists: [
        ...list(ctx, 'compliance', 'Yasal takipler', 'Bitiş', data.compliance, 'compliances', 'Süresi yaklaşan ya da geçen yasal takip yok.'),
        ...list(ctx, 'services', 'Zamanı gelen servisler', 'Sonraki tarih', data.services, 'services', 'Zamanı gelen servis yok.'),
      ],
      charts: (await ctx.can('fleet.fuel-log.report')) ? ctx.url('fuel-logs.report-summary') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}

/** Sabah işini beklemeden hatırlatmaları ve MTV taksitlerini çalıştırır. */
export async function runDaily(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(RunFleetDaily, {})
  return respond.redirect(`${ctx.url('workspace.index')}?ran=1`)
}
