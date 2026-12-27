import { __ } from '@atlas/kernel'
import { sumDecimals, widgetDate, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { ActivityKindOptions, GetLeadScoring, LeadMachine, ListActivities, ListLeads, ListOpportunities, ListStages } from '../contracts/index.ts'

const OPEN = ['open', 'quoted']
const open = async (ctx: WidgetContext) => (await ctx.queries.ask(ListOpportunities, {})).filter((o) => OPEN.includes(o.status))

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni fırsat', route: 'opportunities.new', order: 30 })
  widgets.define({
    id: 'my-activities',
    kind: 'list',
    title: 'Aktivitelerim',
    description: 'Size atanmış, yapılmamış arama, toplantı ve görevler.',
    icon: 'ti ti-calendar-event',
    permission: 'crm.activity.read',
    brief: 'geciken aktivite',
    suggest: 16,
    load: async (ctx) => ({
      items: (await ctx.queries.ask(ListActivities, {}))
        .filter((a) => a.status === 'planned' && a.ownerId === ctx.userId)
        .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
        .map((a) => ({
          title: a.subject,
          detail: ActivityKindOptions.find((o) => o.value === a.kind)?.label ?? '',
          href: ctx.url('activities.show', { id: a.id }),
          note: widgetDate(a.dueOn),
          late: a.dueOn < ctx.today,
        })),
      empty: __('Planlanmış aktiviteniz yok.'),
      href: ctx.url('activities.calendar'),
    }),
  })
  widgets.define({
    id: 'pipeline-value',
    kind: 'stat',
    title: 'Açık fırsatlar (TRY)',
    description: 'Açık fırsatların beklenen geliri ve sayısı.',
    icon: 'ti ti-target-arrow',
    permission: 'crm.opportunity.read',
    suggest: 18,
    async load(ctx) {
      const rows = await open(ctx)
      return { value: widgetMoney(sumDecimals(rows.map((o) => o.expectedRevenue))), note: __('{count} fırsat', { count: rows.length }), href: ctx.url('opportunities.board') }
    },
  })
  widgets.define({
    id: 'pipeline',
    kind: 'chart',
    title: 'Satış hunisi (TRY)',
    description: 'Açık fırsatların beklenen geliri, aşamalara göre.',
    icon: 'ti ti-filter',
    permission: ['crm.opportunity.read', 'crm.stage.read'],
    suggest: 26,
    async load(ctx) {
      const [rows, stages] = await Promise.all([open(ctx), ctx.queries.ask(ListStages, {})])
      const byStage = Map.groupBy(rows, (o) => o.stageId)
      return {
        look: 'bar',
        items: stages.flatMap((s) => {
          const total = sumDecimals((byStage.get(s.id) ?? []).map((o) => o.expectedRevenue))
          return byStage.has(s.id) ? [{ label: s.name, value: Number(total), text: widgetMoney(total) }] : []
        }),
        empty: __('Açık fırsat yok.'),
        href: ctx.url('opportunities.board'),
      }
    },
  })
  widgets.define({
    id: 'hot-leads',
    kind: 'list',
    title: 'Sıcak adaylar',
    description: 'Puanı sıcak aday eşiğine ulaşmış açık adaylar, en yüksek puandan başlayarak.',
    icon: 'ti ti-flame',
    permission: 'crm.lead.read',
    async load(ctx) {
      const [leads, { hotScore }] = await Promise.all([ctx.queries.ask(ListLeads, {}), ctx.queries.ask(GetLeadScoring, {})])
      return {
        items: leads
          .filter((l) => (LeadMachine.editable as readonly string[]).includes(l.status) && (l.score ?? 0) >= hotScore)
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
          .map((l) => ({ title: l.companyName, detail: l.title, href: ctx.url('leads.show', { id: l.id }), note: __('{score} puan', { score: l.score }) })),
        empty: __('Sıcak aday yok.'),
        href: ctx.url('leads.index'),
      }
    },
  })
  widgets.define({
    id: 'new-leads',
    kind: 'stat',
    title: 'Görüşülmemiş aday',
    description: 'Henüz iletişime geçilmemiş yeni adaylar.',
    icon: 'ti ti-user-plus',
    permission: 'crm.lead.read',
    load: async (ctx) => ({ value: String((await ctx.queries.ask(ListLeads, {})).filter((l) => l.status === 'new').length), href: ctx.url('leads.index') }),
  })
}
