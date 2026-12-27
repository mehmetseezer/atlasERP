import { __ } from '@atlas/kernel'
import { widgetDate, type WidgetRegistry } from '@atlas/sdk'
import { ListEmployees, ListLeaveRequests } from '../contracts/index.ts'

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.define({
    id: 'headcount',
    kind: 'stat',
    title: 'Çalışan sayısı',
    description: 'Görebildiğiniz, çalışmakta olan personel.',
    icon: 'ti ti-users',
    permission: 'hr.employee.read',
    load: async (ctx) => ({ value: String((await ctx.queries.ask(ListEmployees, {})).filter((e) => e.stage === 'active').length), href: ctx.url('employees.index') }),
  })
  widgets.define({
    id: 'on-leave',
    kind: 'list',
    title: 'Bugün izinde olanlar',
    description: 'Görebildiğiniz personelden bugün onaylı izinde olanlar.',
    icon: 'ti ti-calendar-event',
    permission: ['hr.leave-request.read', 'hr.employee.read'],
    suggest: 38,
    async load(ctx) {
      const [requests, employees] = await Promise.all([ctx.queries.ask(ListLeaveRequests, {}), ctx.queries.ask(ListEmployees, {})])
      const names = new Map(employees.map((e) => [e.id, e.name]))
      return {
        items: requests
          .filter((r) => r.status === 'approved' && r.startDate <= ctx.today && r.endDate >= ctx.today && names.has(r.employeeId))
          .map((r) => ({ title: names.get(r.employeeId)!, detail: r.halfDay ? __('Yarım gün') : __('{endDate} dahil', { endDate: widgetDate(r.endDate) }), href: ctx.url('leave-requests.show', { id: r.id }) })),
        empty: __('Bugün izinde olan yok.'),
        href: ctx.url('leave-requests.calendar'),
      }
    },
  })
  widgets.define({
    id: 'leave-waiting',
    kind: 'list',
    title: 'Onayımı bekleyen izinler',
    description: 'Yönetici olarak karar vermeniz gereken izin talepleri.',
    icon: 'ti ti-hourglass',
    permission: ['hr.leave-request.read', 'hr.employee.read', 'hr.leave-request.approve'],
    suggest: 20,
    async load(ctx) {
      const [requests, employees] = await Promise.all([ctx.queries.ask(ListLeaveRequests, {}), ctx.queries.ask(ListEmployees, {})])
      const names = new Map(employees.map((e) => [e.id, e.name]))
      return {
        items: requests
          .filter((r) => r.status === 'submitted' && r.approverUserId === ctx.userId)
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
          .map((r) => ({ title: names.get(r.employeeId) ?? r.number, detail: r.number, href: ctx.url('leave-requests.show', { id: r.id }), note: `${widgetDate(r.startDate)} – ${widgetDate(r.endDate)}` })),
        empty: __('Onayınızı bekleyen izin yok.'),
        href: `${ctx.url('leave-requests.index')}?mine=1`,
      }
    },
  })
}
