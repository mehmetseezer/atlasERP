import { __, numberLocale } from '@atlas/kernel'
import { widgetAlarm, widgetDate, type WidgetRegistry } from '@atlas/sdk'
import { GetTimesheetWeek, ListPendingTimesheets, ListProjects, ListTaskStatuses, ListTasks } from '../contracts/index.ts'

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni görev', route: 'tasks.new', order: 50 })
  widgets.define({
    id: 'my-tasks',
    kind: 'list',
    title: 'Görevlerim',
    description: 'Size atanmış, bitmemiş proje görevleri; terminine göre.',
    icon: 'ti ti-checklist',
    permission: ['project.task.read', 'project.task-status.read'],
    brief: 'geciken görev',
    suggest: 14,
    async load(ctx) {
      const [tasks, statuses] = await Promise.all([ctx.queries.ask(ListTasks, {}), ctx.queries.ask(ListTaskStatuses, {})])
      const status = new Map(statuses.map((s) => [s.id, s]))
      return {
        items: tasks
          .filter((t) => t.assigneeId === ctx.userId && !status.get(t.statusId ?? '')?.isDone)
          .sort((a, b) => (a.plannedEnd ?? '9').localeCompare(b.plannedEnd ?? '9'))
          .map((t) => ({
            title: t.name,
            detail: [t.number, status.get(t.statusId ?? '')?.name].filter(Boolean).join(' · '),
            href: ctx.url('tasks.show', { id: t.id }),
            note: widgetDate(t.plannedEnd),
            late: !!t.plannedEnd && t.plannedEnd < ctx.today,
          })),
        empty: __('Bekleyen göreviniz yok.'),
        href: `${ctx.url('tasks.board')}?mine=1`,
      }
    },
  })
  widgets.define({
    id: 'my-week',
    kind: 'stat',
    title: 'Bu hafta yazdığım süre',
    description: 'Bu haftanın zaman kayıtlarınızın toplamı.',
    icon: 'ti ti-clock',
    permission: ['project.timesheet.read', 'project.timesheet.create'],
    async load(ctx) {
      const { total } = await ctx.queries.ask(GetTimesheetWeek, {})
      return { value: Number(total).toLocaleString(numberLocale(), { maximumFractionDigits: 2 }), suffix: __('saat'), href: ctx.url('timesheets.week') }
    },
  })
  widgets.define({
    id: 'timesheet-approvals',
    kind: 'stat',
    title: 'Onayımı bekleyen zaman',
    description: 'Onaylamanız gereken zaman kayıtları.',
    icon: 'ti ti-hourglass',
    permission: 'project.timesheet.approve',
    suggest: 32,
    async load(ctx) {
      const count = (await ctx.queries.ask(ListPendingTimesheets, {})).length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: ctx.url('timesheets.approvals') }
    },
  })
  widgets.define({
    id: 'active-projects',
    kind: 'stat',
    title: 'Süren projeler',
    description: 'Etkin durumdaki proje sayısı.',
    icon: 'ti ti-briefcase',
    permission: 'project.project.read',
    load: async (ctx) => ({ value: String((await ctx.queries.ask(ListProjects, {})).filter((p) => p.status === 'active').length), href: ctx.url('projects.board') }),
  })
}
