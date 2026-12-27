import { __ } from '@atlas/kernel'
import { widgetAlarm, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetPayrollOverview, PeriodMachine } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetPayrollOverview, {})

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const permission = ['payroll.workspace.read', 'payroll.period.read']
  widgets.define({
    id: 'period',
    kind: 'stat',
    title: 'Bordro dönemi',
    description: 'Sıradaki bordro döneminin durumu.',
    icon: 'ti ti-calendar-dollar',
    permission,
    suggest: 40,
    async load(ctx) {
      const { period, check } = await overview(ctx)
      if (!period) return { value: __('Yok'), note: __('Açık dönem yok'), href: ctx.url('periods.index') }
      const blockers = check?.blockers.length ?? 0
      return {
        value: PeriodMachine.states.find((s) => s.id === period.status)?.label ?? period.status,
        note: blockers ? __('{month} · {blockers} engel', { month: period.month, blockers }) : period.month,
        tone: widgetAlarm(blockers, 'danger'),
        href: ctx.url('periods.show', { id: period.id }),
      }
    },
  })
  widgets.define({
    id: 'pending-approvals',
    kind: 'stat',
    title: 'Onay bekleyen bordro',
    description: 'Onaya gönderilmiş bordro dönemleri.',
    icon: 'ti ti-checklist',
    permission,
    async load(ctx) {
      const { pendingApprovals } = await overview(ctx)
      return { value: String(pendingApprovals), tone: widgetAlarm(pendingApprovals, 'warning'), href: ctx.url('periods.index') }
    },
  })
}
