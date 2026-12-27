/** Filo · Çalışma alanı: süresi yaklaşan yasal takipler, zamanı gelen servisler, bu ayın yakıtı ve bekleyen ekstre satırları. */
import { __, translated, dateText, numberLocale } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetFleetOverview, RunFleetDaily, type AttentionDto } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const int = (n: number) => n.toLocaleString(numberLocale())
const MAX_ROWS = 20

function remaining({ daysLeft, kmLeft }: AttentionDto): string {
  const days = daysLeft === null ? '' : daysLeft < 0 ? __('{daysLeft} gün geçti', { daysLeft: int(-daysLeft) }) : daysLeft === 0 ? __('bugün') : __('{daysLeft} gün', { daysLeft: int(daysLeft) })
  const km = kmLeft === null ? '' : kmLeft < 0 ? __('{kmLeft} km geçti', { kmLeft: int(-kmLeft) }) : `${int(kmLeft)} km`
  return [days, km].filter(Boolean).join(', ')
}
const late = (a: AttentionDto) => (a.daysLeft !== null && a.daysLeft < 0) || (a.kmLeft !== null && a.kmLeft < 0)
const rows = (ctx: HttpRequestContext, list: readonly AttentionDto[] | null, route: string) =>
  (list ?? []).slice(0, MAX_ROWS).map((a) => ({ href: ctx.url(route, { id: a.id }), plate: a.plate, label: a.label, date: dmy(a.date), remaining: remaining(a), late: late(a) }))

const LINKS = translated([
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
] as const)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const data = await ctx.queries.ask(GetFleetOverview, {})
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  const allowed = await Promise.all(LINKS.map(([entity]) => ctx.can(`fleet.${entity}.read`)))
  LINKS.forEach(([, route, label], i) => allowed[i] && links.push({ label, href: ctx.url(route) }))
  if (data.vehicles) {
    const href = ctx.url('vehicles.index')
    tiles.push({ title: __('Kullanımdaki araç'), value: int(data.vehicles.active), icon: 'ti ti-car', href })
    if (data.vehicles.inService) tiles.push({ title: __('Serviste'), value: int(data.vehicles.inService), icon: 'ti ti-tool', href, color: 'amber' })
  }
  if (data.compliance) {
    const expired = data.compliance.filter(late).length
    const href = ctx.url('compliances.index')
    tiles.push({ title: __('Süresi yaklaşan takip'), value: int(data.compliance.length - expired), icon: 'ti ti-shield-check', href, ...(data.compliance.length > expired ? { color: 'amber' } : {}) })
    tiles.push({ title: __('Süresi geçen takip'), value: int(expired), icon: 'ti ti-shield-x', href, ...(expired ? { color: 'rose' } : {}) })
  }
  if (data.services) tiles.push({ title: __('Servisi gelen'), value: int(data.services.length), icon: 'ti ti-calendar-time', href: ctx.url('services.index'), ...(data.services.length ? { color: 'amber' } : {}) })
  if (data.fuelThisMonth !== null) tiles.push({ title: __('Bu ay yakıt (TL)'), value: Number(data.fuelThisMonth).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }), icon: 'ti ti-gas-station', href: ctx.url('fuel-logs.index') })
  if (data.pendingCardLines !== null) tiles.push({ title: __('Eşleşme bekleyen ekstre satırı'), value: int(data.pendingCardLines), icon: 'ti ti-credit-card', href: ctx.url('card-lines.index'), ...(data.pendingCardLines ? { color: 'amber' } : {}) })
  // atlas:tiles
  return respond.view('fleet::workspace', {
    charts: (await ctx.can('fleet.fuel-log.report')) ? ctx.url('fuel-logs.report-summary') : '',
    tiles,
    compliance: rows(ctx, data.compliance, 'compliances.show'),
    services: rows(ctx, data.services, 'services.show'),
    saved: ctx.query.ran === '1' ? __('Hatırlatmalar çalıştırıldı.') : '',
    runUrl: (await ctx.can('fleet.compliance.run')) ? ctx.url('daily.run') : '',
    fuelUrl: (await ctx.can('fleet.fuel-log.create')) ? ctx.url('fuel-logs.new') : '',
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}

/** Sabah işini beklemeden hatırlatmaları ve MTV taksitlerini çalıştırır. */
export async function runDaily(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(RunFleetDaily, {})
  return respond.redirect(`${ctx.url('workspace.index')}?ran=1`)
}
