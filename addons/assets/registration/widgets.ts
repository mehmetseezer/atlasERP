import { widgetAlarm, type WidgetRegistry } from '@atlas/sdk'
import { ListAssets, ListPendingAcquisitions } from '../contracts/index.ts'

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.define({
    id: 'pending-acquisitions',
    kind: 'stat',
    title: 'Bekleyen edinimler',
    description: 'Sabit kıymet kartına dönüştürülmeyi bekleyen alımlar.',
    icon: 'ti ti-inbox',
    permission: 'assets.pending-acquisition.read',
    async load(ctx) {
      const count = (await ctx.queries.ask(ListPendingAcquisitions, {})).filter((d) => d.status === 'pending').length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: ctx.url('pending-acquisitions.index') }
    },
  })
  widgets.define({
    id: 'asset-count',
    kind: 'stat',
    title: 'Sabit kıymetler',
    description: 'Elden çıkarılmamış sabit kıymet sayısı.',
    icon: 'ti ti-building-factory',
    permission: 'assets.asset.read',
    load: async (ctx) => ({ value: String((await ctx.queries.ask(ListAssets, {})).filter((a) => a.status !== 'disposed').length), href: ctx.url('assets.index') }),
  })
}
