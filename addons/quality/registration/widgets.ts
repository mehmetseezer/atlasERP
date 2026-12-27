import { __ } from '@atlas/kernel'
import { widgetAlarm, widgetDate, type WidgetRegistry } from '@atlas/sdk'
import { ListCapaActions, ListInspections, ListNcrs } from '../contracts/index.ts'

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.define({
    id: 'pending-inspections',
    kind: 'stat',
    title: 'Bekleyen muayene',
    description: 'Başlamamış ya da süren muayeneler.',
    icon: 'ti ti-zoom-check',
    permission: 'quality.inspection.read',
    suggest: 36,
    async load(ctx) {
      const count = (await ctx.queries.ask(ListInspections, {})).filter((i) => i.status === 'pending' || i.status === 'in_progress').length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: `${ctx.url('inspections.index')}?open=1` }
    },
  })
  widgets.define({
    id: 'open-ncrs',
    kind: 'stat',
    title: 'Açık uygunsuzluk',
    description: 'Kapanmamış uygunsuzluk kayıtları.',
    icon: 'ti ti-alert-octagon',
    permission: 'quality.ncr.read',
    async load(ctx) {
      const count = (await ctx.queries.ask(ListNcrs, {})).filter((n) => n.status !== 'closed').length
      return { value: String(count), tone: widgetAlarm(count, 'danger'), href: `${ctx.url('ncrs.index')}?open=1` }
    },
  })
  widgets.define({
    id: 'capa-actions',
    kind: 'list',
    title: 'Açık DÖF aksiyonlarım',
    description: 'Sorumlusu olduğunuz düzeltici ve önleyici faaliyet işleri.',
    icon: 'ti ti-refresh-alert',
    permission: 'quality.capa-action.read',
    brief: 'geciken DÖF aksiyonu',
    suggest: 36,
    load: async (ctx) => ({
      items: (await ctx.queries.ask(ListCapaActions, {}))
        .filter((a) => a.status === 'open' && a.ownerId === ctx.userId)
        .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
        .map((a) => ({ title: a.subject, href: ctx.url('capa-actions.show', { id: a.id }), note: widgetDate(a.dueOn), late: a.dueOn < ctx.today })),
      empty: __('Üzerinizde açık aksiyon yok.'),
      href: `${ctx.url('capa-actions.index')}?open=1`,
    }),
  })
}
