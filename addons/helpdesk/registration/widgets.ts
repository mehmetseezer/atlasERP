import { __ } from '@atlas/kernel'
import { widgetAlarm, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { ListTickets, TicketMachine, TicketPriorityOptions } from '../contracts/index.ts'

const ACTIVE = ['new', 'open', 'pending_customer']
const PRIORITY = TicketPriorityOptions.map((o) => o.value as string)
const active = async (ctx: WidgetContext) => (await ctx.queries.ask(ListTickets, {})).filter((t) => ACTIVE.includes(t.status))

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni bilet', route: 'tickets.new', order: 60 })
  const permission = 'helpdesk.ticket.read'
  widgets.define({
    id: 'my-tickets',
    kind: 'list',
    title: 'Biletlerim',
    description: 'Size atanmış açık destek biletleri; önceliğine göre.',
    icon: 'ti ti-headset',
    permission,
    suggest: 18,
    load: async (ctx) => ({
      items: (await active(ctx))
        .filter((t) => t.assigneeId === ctx.userId)
        .sort((a, b) => PRIORITY.indexOf(b.priority ?? '') - PRIORITY.indexOf(a.priority ?? '') || a.createdAt.localeCompare(b.createdAt))
        .map((t) => {
          const state = TicketMachine.states.find((s) => s.id === t.status)
          return {
            title: t.subject,
            detail: [t.number, TicketPriorityOptions.find((o) => o.value === t.priority)?.label].filter(Boolean).join(' · '),
            href: ctx.url('tickets.show', { id: t.id }),
            badge: { text: state?.label ?? t.status, tone: (state && 'tone' in state ? state.tone : undefined) ?? 'neutral' },
          }
        }),
      empty: __('Üzerinizde açık bilet yok.'),
      href: ctx.url('tickets.mine'),
    }),
  })
  widgets.define({
    id: 'unassigned',
    kind: 'stat',
    title: 'Atanmamış biletler',
    description: 'Henüz kimsenin üstlenmediği açık biletler.',
    icon: 'ti ti-user-off',
    permission,
    suggest: 24,
    async load(ctx) {
      const count = (await active(ctx)).filter((t) => !t.assigneeId).length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: ctx.url('tickets.unassigned') }
    },
  })
  widgets.define({
    id: 'by-priority',
    kind: 'chart',
    title: 'Açık biletler, önceliğe göre',
    description: 'Açık biletlerin öncelik dağılımı.',
    icon: 'ti ti-chart-pie',
    permission,
    async load(ctx) {
      const groups = Map.groupBy(await active(ctx), (t): string => t.priority ?? '')
      return {
        look: 'donut',
        items: [...TicketPriorityOptions, { value: '', label: __('Belirtilmemiş') }].flatMap((o) => {
          const count = groups.get(o.value)?.length ?? 0
          return count ? [{ label: o.label, value: count, text: String(count) }] : []
        }),
        empty: __('Açık bilet yok.'),
        href: ctx.url('tickets.board'),
      }
    },
  })
}
