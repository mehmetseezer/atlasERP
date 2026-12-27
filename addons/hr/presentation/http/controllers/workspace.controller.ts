/** İnsan kaynakları · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAssetIssues, ListDepartments, ListDocumentRequirements, ListDocumentTypes, ListEmployeeDocuments, ListEmployees, ListEmployments, ListExpenseCategories, ListExpenses, ListHolidays, ListLeaveEntitlements, ListLeaveRequests, ListLeaveTypes, ListPositions, ListShiftAssignments, ListShifts, ListTerminationCodes } from '../../../contracts/index.ts'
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
    tiles.push({ title: __('Departmanlar'), value: String(count), icon: 'ti ti-hierarchy', href })
    links.push({ label: __('Departmanlar'), href })
  }
  if (await ctx.can('hr.position.read')) {
    const href = ctx.url('positions.index')
    const count = (await ctx.queries.ask(ListPositions, {})).length
    tiles.push({ title: __('Pozisyonlar'), value: String(count), icon: 'ti ti-id-badge-2', href })
    links.push({ label: __('Pozisyonlar'), href })
  }
  if (await ctx.can('hr.employee.read')) {
    const href = ctx.url('employees.index')
    const count = (await ctx.queries.ask(ListEmployees, {})).length
    tiles.push({ title: __('Personeller'), value: String(count), icon: 'ti ti-users', href })
    links.push({ label: __('Personeller'), href })
  }
  if (await ctx.can('hr.termination-code.read')) {
    const href = ctx.url('termination-codes.index')
    const count = (await ctx.queries.ask(ListTerminationCodes, {})).length
    tiles.push({ title: __('Çıkış nedenleri (SGK)'), value: String(count), icon: 'ti ti-logout', href })
    links.push({ label: __('Çıkış nedenleri (SGK)'), href })
  }
  if (await ctx.can('hr.employment.read')) {
    const href = ctx.url('employments.index')
    const count = (await ctx.queries.ask(ListEmployments, {})).length
    tiles.push({ title: __('İstihdam dönemleri'), value: String(count), icon: 'ti ti-file-text', href })
    links.push({ label: __('İstihdam dönemleri'), href })
  }
  if (await ctx.can('hr.leave-type.read')) {
    const href = ctx.url('leave-types.index')
    const count = (await ctx.queries.ask(ListLeaveTypes, {})).length
    tiles.push({ title: __('İzin türleri'), value: String(count), icon: 'ti ti-category', href })
    links.push({ label: __('İzin türleri'), href })
  }
  if (await ctx.can('hr.leave-entitlement.read')) {
    const href = ctx.url('leave-entitlements.index')
    const count = (await ctx.queries.ask(ListLeaveEntitlements, {})).length
    tiles.push({ title: __('İzin hak edişleri'), value: String(count), icon: 'ti ti-calendar-stats', href })
    links.push({ label: __('İzin hak edişleri'), href })
  }
  if (await ctx.can('hr.leave-request.read')) {
    const href = ctx.url('leave-requests.index')
    const count = (await ctx.queries.ask(ListLeaveRequests, {})).length
    tiles.push({ title: __('İzin talepleri'), value: String(count), icon: 'ti ti-calendar-event', href })
    links.push({ label: __('İzin talepleri'), href })
  }
  if (await ctx.can('hr.holiday.read')) {
    const href = ctx.url('holidays.index')
    const count = (await ctx.queries.ask(ListHolidays, {})).length
    tiles.push({ title: __('Resmî tatiller'), value: String(count), icon: 'ti ti-calendar', href })
    links.push({ label: __('Resmî tatiller'), href })
  }
  if (await ctx.can('hr.overview-page.read')) links.push({ label: __('İK panosu'), href: ctx.url('pages.overview') })
  if (await ctx.can('hr.asset-issue.read')) {
    const href = ctx.url('asset-issues.index')
    const count = (await ctx.queries.ask(ListAssetIssues, {})).length
    tiles.push({ title: __('Zimmetler'), value: String(count), icon: 'ti ti-device-laptop', href })
    links.push({ label: __('Zimmetler'), href })
  }
  if (await ctx.can('hr.document-type.read')) {
    const href = ctx.url('document-types.index')
    const count = (await ctx.queries.ask(ListDocumentTypes, {})).length
    tiles.push({ title: __('Belge türleri'), value: String(count), icon: 'ti ti-file-certificate', href })
    links.push({ label: __('Belge türleri'), href })
  }
  if (await ctx.can('hr.document-requirement.read')) {
    const href = ctx.url('document-requirements.index')
    const count = (await ctx.queries.ask(ListDocumentRequirements, {})).length
    tiles.push({ title: __('Belge zorunlulukları'), value: String(count), icon: 'ti ti-file-alert', href })
    links.push({ label: __('Belge zorunlulukları'), href })
  }
  if (await ctx.can('hr.employee-document.read')) {
    const href = ctx.url('employee-documents.index')
    const count = (await ctx.queries.ask(ListEmployeeDocuments, {})).length
    tiles.push({ title: __('Personel belgeleri'), value: String(count), icon: 'ti ti-files', href })
    links.push({ label: __('Personel belgeleri'), href })
  }
  if (await ctx.can('hr.shift.read')) {
    const href = ctx.url('shifts.index')
    const count = (await ctx.queries.ask(ListShifts, {})).length
    tiles.push({ title: __('Vardiyalar'), value: String(count), icon: 'ti ti-clock-hour-8', href })
    links.push({ label: __('Vardiyalar'), href })
  }
  if (await ctx.can('hr.shift-assignment.read')) {
    const href = ctx.url('shift-assignments.index')
    const count = (await ctx.queries.ask(ListShiftAssignments, {})).length
    tiles.push({ title: __('Vardiya atamaları'), value: String(count), icon: 'ti ti-calendar-user', href })
    links.push({ label: __('Vardiya atamaları'), href })
  }
  if (await ctx.can('hr.expense-category.read')) {
    const href = ctx.url('expense-categories.index')
    const count = (await ctx.queries.ask(ListExpenseCategories, {})).length
    tiles.push({ title: __('Masraf türleri'), value: String(count), icon: 'ti ti-category-2', href })
    links.push({ label: __('Masraf türleri'), href })
  }
  if (await ctx.can('hr.expense.read')) {
    const href = ctx.url('expenses.index')
    const count = (await ctx.queries.ask(ListExpenses, {})).length
    tiles.push({ title: __('Masraf talepleri'), value: String(count), icon: 'ti ti-receipt-2', href })
    links.push({ label: __('Masraf talepleri'), href })
  }
  if (await ctx.can('hr.self-service.use')) links.unshift({ label: __('Bilgilerim'), href: ctx.url('me.show') })
  if (await ctx.can('hr.employee-document.read')) links.push({ label: __('Belge takibi'), href: ctx.url('document-gaps.index') })
  if (await ctx.can('hr.shift-assignment.read')) links.push({ label: __('Vardiya planı'), href: ctx.url('shift-plan.index') })
  if (await ctx.can('hr.department.read')) links.push({ label: __('Organizasyon şeması'), href: ctx.url('organization.index') })
  // atlas:tiles
  return respond.view('hr::workspace', {
    charts: (await ctx.can('hr.employee.report')) ? ctx.url('employees.report-headcount') : '',
    tiles,
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
