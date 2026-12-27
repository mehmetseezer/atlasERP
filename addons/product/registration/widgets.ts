import { __, numberLocale } from '@atlas/kernel'
import { widgetAlarm, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetProductWorkspace } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetProductWorkspace, {})

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const permission = 'product.product.read'
  widgets.define({
    id: 'products',
    kind: 'stat',
    title: 'Etkin ürün',
    description: 'Etkin ürün sayısı ve bu ay eklenenler.',
    icon: 'ti ti-package',
    permission,
    async load(ctx) {
      const { counts } = await overview(ctx)
      return { value: counts.active.toLocaleString(numberLocale()), note: __('bu ay {newThisMonth} yeni', { newThisMonth: counts.newThisMonth }), href: ctx.url('products.index') }
    },
  })
  widgets.define({
    id: 'unpriced',
    kind: 'stat',
    title: 'Fiyatı olmayan ürün',
    description: 'Satılabilir olup fiyat tanımlanmamış ürünler.',
    icon: 'ti ti-tag',
    permission,
    async load(ctx) {
      const { unpriced } = (await overview(ctx)).counts
      return { value: String(unpriced), tone: widgetAlarm(unpriced, 'warning'), href: ctx.url('workspace.index') }
    },
  })
}
