import { __ } from '@atlas/kernel'
import { stateTone, widgetAlarm, widgetDate, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { ListEquipmentList, ListRequests, ListWorkOrders, WorkOrderMachine } from '../contracts/index.ts'

const ACTIVE = ['draft', 'scheduled', 'in_progress', 'waiting_parts']
const active = async (ctx: WidgetContext) => (await ctx.queries.ask(ListWorkOrders, {})).filter((o) => ACTIVE.includes(o.status))

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.define({
    id: 'equipment-down',
    kind: 'stat',
    title: 'Arızalı ekipman',
    description: 'Şu anda duran ekipman sayısı.',
    icon: 'ti ti-tool',
    permission: 'maintenance.equipment.read',
    suggest: 34,
    async load(ctx) {
      const count = (await ctx.queries.ask(ListEquipmentList, {})).filter((e) => e.status === 'down').length
      return { value: String(count), tone: widgetAlarm(count, 'danger'), href: ctx.url('equipment-list.index') }
    },
  })
  widgets.define({
    id: 'my-orders',
    kind: 'list',
    title: 'Bakım iş emirlerim',
    description: 'Size atanmış açık bakım iş emirleri.',
    icon: 'ti ti-user-check',
    permission: 'maintenance.work-order.read',
    brief: 'geciken bakım işi',
    suggest: 24,
    load: async (ctx) => ({
      items: (await active(ctx))
        .filter((o) => o.technicianId === ctx.userId)
        .sort((a, b) => (a.dueOn ?? '9').localeCompare(b.dueOn ?? '9'))
        .map((o) => ({
          title: o.subject,
          detail: o.number,
          href: ctx.url('work-orders.show', { id: o.id }),
          badge: { text: WorkOrderMachine.states.find((s) => s.id === o.status)?.label ?? o.status, tone: stateTone(WorkOrderMachine, o.status) },
          note: widgetDate(o.dueOn),
          late: !!o.dueOn && o.dueOn < ctx.today,
        })),
      empty: __('Üzerinizde bakım iş emri yok.'),
      href: ctx.url('work-orders.board'),
    }),
  })
  widgets.define({
    id: 'new-requests',
    kind: 'stat',
    title: 'Bekleyen arıza bildirimi',
    description: 'Henüz işleme alınmamış arıza bildirimleri.',
    icon: 'ti ti-alert-triangle',
    permission: 'maintenance.request.read',
    async load(ctx) {
      const count = (await ctx.queries.ask(ListRequests, {})).filter((r) => r.status === 'new').length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: ctx.url('requests.index') }
    },
  })
}
