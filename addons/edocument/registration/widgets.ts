import { __, translated } from '@atlas/kernel'
import { widgetAlarm, widgetDate, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetInboxSummary, ListEDocuments } from '../contracts/index.ts'

const PROBLEM: Readonly<Record<string, string>> = translated({ error: 'Hatalı', failed: 'Gönderilemedi', rejected: 'Reddedildi' })
const problems = async (ctx: WidgetContext) => (await ctx.queries.ask(ListEDocuments, {})).filter((d) => d.status in PROBLEM && !d.resolvedAt)

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const permission = 'edocument.document.read'
  widgets.define({
    id: 'problems',
    kind: 'stat',
    title: 'Sorunlu e-Belge',
    description: 'Hatalı, gönderilemeyen ya da reddedilen giden e-Belgeler.',
    icon: 'ti ti-alert-triangle',
    permission,
    suggest: 25,
    async load(ctx) {
      const count = (await problems(ctx)).length
      return { value: String(count), tone: widgetAlarm(count, 'danger'), href: ctx.url('workspace.index') }
    },
  })
  widgets.define({
    id: 'problem-list',
    kind: 'list',
    title: 'Sorunlu e-Belgeler',
    description: 'Müdahale bekleyen e-Belgeler ve durumları.',
    icon: 'ti ti-file-invoice',
    permission,
    load: async (ctx) => ({
      items: (await problems(ctx)).map((d) => ({ title: d.receiverName, detail: [d.documentNo, widgetDate(d.issueDate)].filter(Boolean).join(' · '), badge: { text: PROBLEM[d.status]!, tone: 'danger' as const } })),
      empty: __('Sorunlu belge yok.'),
      href: ctx.url('workspace.index'),
    }),
  })
  widgets.define({
    id: 'inbox',
    kind: 'stat',
    title: 'İşlem bekleyen gelen e-Belge',
    description: 'Alış faturasına ya da mal kabule dönüştürülmemiş gelen e-Fatura ve e-İrsaliyeler.',
    icon: 'ti ti-inbox',
    permission: 'edocument.inbox.read',
    async load(ctx) {
      const s = await ctx.queries.ask(GetInboxSummary, {})
      const count = s.todo.efatura + s.todo.eirsaliye
      return { value: String(count), tone: widgetAlarm(s.urgent + s.failed, 'warning'), href: `${ctx.url(count && !s.todo.efatura ? 'inbox-eirsaliye.index' : 'inbox-efatura.index')}?view=todo` }
    },
  })
}
