import { __ } from '@atlas/kernel'
import { widgetAlarm, type WidgetRegistry } from '@atlas/sdk'
import { ListJournalEntries, ListPostingEvents } from '../contracts/index.ts'

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const permission = 'accounting.entry.read'
  widgets.define({
    id: 'draft-entries',
    kind: 'stat',
    title: 'Taslak fiş',
    description: 'Kesinleştirilmeyi bekleyen yevmiye fişleri.',
    icon: 'ti ti-notes',
    permission,
    async load(ctx) {
      const drafts = await ctx.queries.ask(ListJournalEntries, { status: 'draft' })
      const unbalanced = drafts.filter((e) => !e.isBalanced).length
      return { value: String(drafts.length), ...(unbalanced ? { note: __('{unbalanced} dengesiz', { unbalanced }) } : {}), tone: widgetAlarm(unbalanced, 'warning'), href: `${ctx.url('entries.index')}?status=draft` }
    },
  })
  widgets.define({
    id: 'failed-postings',
    kind: 'stat',
    title: 'Eşlenemeyen olay',
    description: 'Muhasebe fişine dönüştürülemeyen işlemler.',
    icon: 'ti ti-alert-triangle',
    permission,
    suggest: 38,
    async load(ctx) {
      const count = (await ctx.queries.ask(ListPostingEvents, { status: 'failed' })).length
      return { value: String(count), tone: widgetAlarm(count, 'danger'), href: ctx.url('postings.index') }
    },
  })
}
