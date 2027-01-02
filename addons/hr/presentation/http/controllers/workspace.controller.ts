/** İnsan kaynakları · Çalışma alanı: bugün yapılacaklar, kim yok, yaklaşan günler (ADR-0083). */
import { __, dateText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetHrAgenda } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
  trendLabel?: string
}
const MAX_TODOS = 12

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const a = await ctx.queries.ask(GetHrAgenda, {})
  const can = (p: string) => ctx.can(`hr.${p}`)
  const [hire, jobs, leave, bulk, importing, self, departments, positions, documents, assets, shifts, expenses, entitlements, settings, report] = await Promise.all(
    ['employee.create', 'employment.read', 'leave-request.read', 'leave-request.bulk', 'employee.import', 'self-service.use', 'department.read', 'position.read', 'employee-document.read', 'asset-issue.read', 'shift-assignment.read', 'expense.read', 'leave-entitlement.read', 'settings.manage', 'employee.report'].map(can)
  )
  const tiles: Tile[] = []
  if (a.headcount !== null) tiles.push({ title: __('Çalışan'), value: String(a.headcount), icon: 'ti ti-users', href: ctx.url('employees.index') })
  if (a.away) tiles.push({ title: __('Bugün izinde'), value: String(a.away.length), icon: 'ti ti-calendar-event', href: ctx.url('leave-requests.calendar') })
  if (leave) tiles.push({ title: __('Kararınızı bekleyen'), value: String(a.waiting), icon: 'ti ti-hourglass', href: `${ctx.url('leave-requests.index')}?status=submitted` })
  if (a.sgk) tiles.push({ title: __('SGK bildirimi'), value: String(a.sgk.late + a.sgk.due), icon: 'ti ti-building-bank', href: ctx.url('sgk-filings.index'), ...(a.sgk.late ? { color: 'rose', trendLabel: __('{count} gecikti', { count: a.sgk.late }) } : {}) })

  const link = (show: boolean | undefined, label: string, route: string) => (show ? [{ label, href: ctx.url(route) }] : [])
  const people = a.headcount !== null
  /** Üretilen modül sayfalarının bağlantıları buraya eklenir */
  const links: Array<{ label: string; href: string }> = []
  const groups = [
    { title: __('Personel'), links: [...link(self, __('Bilgilerim'), 'me.show'), ...link(people, __('Personeller'), 'employees.index'), ...link(jobs, __('İstihdam dönemleri'), 'employments.index'), ...link(!!a.sgk, __('SGK bildirimleri'), 'sgk-filings.index'), ...link(departments, __('Organizasyon şeması'), 'organization.index')] },
    { title: __('İzin ve vardiya'), links: [...link(leave, __('İzin talepleri'), 'leave-requests.index'), ...link(leave, __('İzin takvimi'), 'leave-requests.calendar'), ...link(leave, __('İzin bakiyeleri'), 'leave-balances.index'), ...link(entitlements, __('İzin hak edişleri'), 'leave-entitlements.index'), ...link(shifts, __('Vardiya planı'), 'shift-plan.index')] },
    { title: __('Zimmet, belge ve masraf'), links: [...link(assets, __('Zimmetler'), 'asset-issues.index'), ...link(documents, __('Belge takibi'), 'document-gaps.index'), ...link(expenses, __('Masraf talepleri'), 'expenses.index')] },
    { title: __('Kurulum'), links: [...link(importing, __('Personel aktar'), 'people-import.new'), ...link(departments, __('Departmanlar'), 'departments.index'), ...link(positions, __('Pozisyonlar'), 'positions.index'), ...link(settings, __('Ayarlar'), 'settings.show')] },
    ...(links.length ? [{ title: __('Kayıtlar'), links }] : []),
  ].filter((g) => g.links.length)
  // atlas:tiles
  return respond.view('hr::workspace', {
    charts: report && people && a.headcount ? ctx.url('employees.report-headcount') : '',
    tiles,
    todos: a.todos.slice(0, MAX_TODOS).map((t) => ({ ...t, action: t.href ? { text: t.action, href: t.href } : null })),
    moreTodos: Math.max(0, a.todos.length - MAX_TODOS),
    empty: a.headcount === 0 && hire,
    away: a.away && a.away.map((x) => ({ name: x.name, note: x.halfDay ? __('Yarım gün') : __('{endDate} dahil', { endDate: dateText(x.until) }), href: ctx.url('employees.show', { id: x.employeeId }) })),
    celebrations: a.celebrations.map((x) => ({ name: x.name, note: `${dateText(x.date)} · ${x.kind === 'birthday' ? __('doğum günü') : __('işyerinde {years}. yılı doluyor', { years: x.years })}`, href: ctx.url('employees.show', { id: x.employeeId }) })),
    actions: { hire: hire && jobs ? ctx.url('hiring.new') : '', bulkLeave: bulk ? ctx.url('bulk-leave.new') : '', importing: importing ? ctx.url('people-import.new') : '' },
    groups,
  })
}
