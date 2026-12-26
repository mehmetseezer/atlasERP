/** İnsan kaynakları · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListDepartments, ListEmployees, ListEmployments, ListHolidays, ListLeaveEntitlements, ListLeaveRequests, ListLeaveTypes, ListPositions, ListTerminationCodes } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('hr.department.read')) {
    const href = ctx.url('departments.index')
    const count = (await ctx.queries.ask(ListDepartments, {})).length
    tiles.push({ title: 'Departmanlar', value: String(count), icon: 'ti ti-hierarchy', href })
    links.push({ label: 'Departmanlar', href })
  }
  if (await ctx.can('hr.position.read')) {
    const href = ctx.url('positions.index')
    const count = (await ctx.queries.ask(ListPositions, {})).length
    tiles.push({ title: 'Pozisyonlar', value: String(count), icon: 'ti ti-id-badge-2', href })
    links.push({ label: 'Pozisyonlar', href })
  }
  if (await ctx.can('hr.employee.read')) {
    const href = ctx.url('employees.index')
    const count = (await ctx.queries.ask(ListEmployees, {})).length
    tiles.push({ title: 'Personeller', value: String(count), icon: 'ti ti-users', href })
    links.push({ label: 'Personeller', href })
  }
  if (await ctx.can('hr.termination-code.read')) {
    const href = ctx.url('termination-codes.index')
    const count = (await ctx.queries.ask(ListTerminationCodes, {})).length
    tiles.push({ title: 'Çıkış nedenleri (SGK)', value: String(count), icon: 'ti ti-logout', href })
    links.push({ label: 'Çıkış nedenleri (SGK)', href })
  }
  if (await ctx.can('hr.employment.read')) {
    const href = ctx.url('employments.index')
    const count = (await ctx.queries.ask(ListEmployments, {})).length
    tiles.push({ title: 'İstihdam dönemleri', value: String(count), icon: 'ti ti-file-text', href })
    links.push({ label: 'İstihdam dönemleri', href })
  }
  if (await ctx.can('hr.leave-type.read')) {
    const href = ctx.url('leave-types.index')
    const count = (await ctx.queries.ask(ListLeaveTypes, {})).length
    tiles.push({ title: 'İzin türleri', value: String(count), icon: 'ti ti-category', href })
    links.push({ label: 'İzin türleri', href })
  }
  if (await ctx.can('hr.leave-entitlement.read')) {
    const href = ctx.url('leave-entitlements.index')
    const count = (await ctx.queries.ask(ListLeaveEntitlements, {})).length
    tiles.push({ title: 'İzin hak edişleri', value: String(count), icon: 'ti ti-calendar-stats', href })
    links.push({ label: 'İzin hak edişleri', href })
  }
  if (await ctx.can('hr.leave-request.read')) {
    const href = ctx.url('leave-requests.index')
    const count = (await ctx.queries.ask(ListLeaveRequests, {})).length
    tiles.push({ title: 'İzin talepleri', value: String(count), icon: 'ti ti-calendar-event', href })
    links.push({ label: 'İzin talepleri', href })
  }
  if (await ctx.can('hr.holiday.read')) {
    const href = ctx.url('holidays.index')
    const count = (await ctx.queries.ask(ListHolidays, {})).length
    tiles.push({ title: 'Resmî tatiller', value: String(count), icon: 'ti ti-calendar', href })
    links.push({ label: 'Resmî tatiller', href })
  }
  if (await ctx.can('hr.overview-page.read')) links.push({ label: 'İK panosu', href: ctx.url('pages.overview') })
  // atlas:tiles
  return respond.view('hr::workspace', {
    charts: (await ctx.can('hr.employee.report')) ? ctx.url('employees.report-headcount') : '',
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
