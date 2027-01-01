import { __ } from '@atlas/kernel'
import { localDate, widgetDate, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetLogisticsOverview, type OverviewRowDto } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetLogisticsOverview, {})
const rows = (ctx: WidgetContext, list: readonly OverviewRowDto[] | null, route: string) =>
  (list ?? []).map((r) => ({ title: [r.title, r.detail].filter(Boolean).join(' · '), href: ctx.url(route, { id: r.id }), note: widgetDate(r.date), late: !!r.date && r.date < localDate(new Date()) }))

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const workspace = 'logistics.workspace.read'
  widgets.define({
    id: 'waiting',
    kind: 'list',
    title: 'Araç bekleyen işler',
    description: 'Henüz araç verilmemiş taşıma işleri, yükleme gününe göre.',
    icon: 'ti ti-package-export',
    permission: [workspace, 'logistics.order.read'],
    suggest: 32,
    load: async (ctx) => ({ items: rows(ctx, (await overview(ctx)).waiting, 'orders.show'), empty: __('Araç bekleyen iş yok.'), href: ctx.url('orders.board') }),
  })
  widgets.define({
    id: 'documents',
    kind: 'list',
    title: 'Nakliye belgeleri',
    description: 'Süresi yaklaşan ya da dolan şirket, araç ve şoför belgeleri.',
    icon: 'ti ti-file-certificate',
    permission: [workspace, 'logistics.document.read'],
    suggest: 33,
    load: async (ctx) => ({ items: rows(ctx, (await overview(ctx)).documents, 'documents.show'), empty: __('Süresi yaklaşan belge yok.'), href: ctx.url('documents.calendar') }),
  })
  widgets.define({
    id: 'profit',
    kind: 'stat',
    title: 'Bu ay kâr (TL)',
    description: 'Çıkışı bu ay olan seferlerin satış ve maliyet farkı.',
    icon: 'ti ti-chart-bar',
    permission: [workspace, 'logistics.trip.read'],
    load: async (ctx) => ({ value: widgetMoney((await overview(ctx)).profitThisMonth ?? '0'), href: ctx.url('trips.index') }),
  })
}
