import { __, numberLocale } from '@atlas/kernel'
import { widgetAlarm, widgetDate, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { ListPurchaseOrders, ListPurchaseRequisitions, ListReorderSuggestions } from '../contracts/index.ts'

const confirmed = (ctx: WidgetContext) => ctx.queries.ask(ListPurchaseOrders, { status: 'confirmed' })

const due = (o: { readonly promisedDate: string; readonly expectedDate: string }) => o.promisedDate || o.expectedDate

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni satın alma talebi', route: 'requisitions.new', order: 40 })
  const order = 'purchase.order.read'
  widgets.define({
    id: 'requisitions-awaiting',
    kind: 'stat',
    title: 'Onayımı bekleyen talepler',
    description: 'Kararınızı bekleyen satın alma talepleri.',
    icon: 'ti ti-clipboard-check',
    permission: ['purchase.requisition.read', 'purchase.requisition.approve'],
    suggest: 26,
    async load(ctx) {
      const count = (await ctx.queries.ask(ListPurchaseRequisitions, { awaitingDecision: true })).length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: `${ctx.url('requisitions.index')}?status=awaiting` }
    },
  })
  widgets.define({
    id: 'open-orders',
    kind: 'stat',
    title: 'Açık satın alma siparişi',
    description: 'Onaylanmış, kapanmamış satın alma siparişleri.',
    icon: 'ti ti-shopping-cart',
    permission: order,
    suggest: 28,
    load: async (ctx) => ({ value: String((await confirmed(ctx)).length), href: `${ctx.url('orders.index')}?status=confirmed` }),
  })
  widgets.define({
    id: 'late-deliveries',
    kind: 'list',
    title: 'Geciken tedarikçi teslimatları',
    description: 'Tedarikçinin söz verdiği ya da bizim beklediğimiz günü geçen siparişler.',
    icon: 'ti ti-truck-delivery',
    permission: order,
    suggest: 28,
    load: async (ctx) => ({
      items: (await confirmed(ctx))
        .filter((o) => o.isLate)
        .sort((a, b) => due(a).localeCompare(due(b)))
        .map((o) => ({ title: o.supplierName, detail: o.number, href: ctx.url('orders.show', { id: o.id }), note: widgetDate(due(o)), late: true })),
      empty: __('Geciken teslimat yok.'),
      href: `${ctx.url('orders.index')}?status=late`,
    }),
  })
  widgets.define({
    id: 'reorder',
    kind: 'list',
    title: 'İkmal önerileri',
    description: 'Stoku azalan ve satın alınması önerilen ürünler.',
    icon: 'ti ti-package',
    permission: 'purchase.requisition.read',
    load: async (ctx) => ({
      items: (await ctx.queries.ask(ListReorderSuggestions, { status: 'open' })).map((s) => ({ title: s.variantName, detail: s.variantCode, note: Number(s.qty).toLocaleString(numberLocale()) })),
      empty: __('Açık ikmal önerisi yok.'),
      href: ctx.url('reorder.index'),
    }),
  })
}
