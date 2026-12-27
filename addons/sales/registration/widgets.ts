import { __ } from '@atlas/kernel'
import { shiftMonth, widgetAlarm, widgetDate, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetSalesSummary, GetSalesWorkspace } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetSalesWorkspace, {})
const TREND_MONTHS = 6

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni sipariş', route: 'orders.new', order: 10 })
  const order = 'sales.order.read'
  widgets.define({
    id: 'month-sales',
    kind: 'stat',
    title: 'Bu ay satış (TRY)',
    description: 'Bu ay onaylanan siparişlerin tutarı ve sayısı.',
    icon: 'ti ti-chart-bar',
    permission: order,
    suggest: 10,
    async load(ctx) {
      const d = await overview(ctx)
      return { value: widgetMoney(d.monthTotalLocal), note: __('{monthOrderCount} sipariş', { monthOrderCount: d.monthOrderCount }), href: ctx.url('orders.index') }
    },
  })
  widgets.define({
    id: 'pending-approval',
    kind: 'stat',
    title: 'Onay bekleyen sipariş',
    description: 'Onaya gönderilmiş satış siparişleri.',
    icon: 'ti ti-hourglass',
    permission: order,
    async load(ctx) {
      const { pendingApproval } = await overview(ctx)
      return { value: String(pendingApproval), tone: widgetAlarm(pendingApproval, 'warning'), href: `${ctx.url('orders.index')}?status=pending_approval` }
    },
  })
  widgets.define({
    id: 'on-hold',
    kind: 'stat',
    title: 'Kredi blokesindeki sipariş',
    description: 'Kredi sınırı nedeniyle bekletilen siparişler.',
    icon: 'ti ti-lock',
    permission: order,
    async load(ctx) {
      const { onHold } = await overview(ctx)
      return { value: String(onHold), tone: widgetAlarm(onHold, 'danger'), href: `${ctx.url('orders.index')}?status=on_hold` }
    },
  })
  widgets.define({
    id: 'to-deliver',
    kind: 'stat',
    title: 'Sevk bekleyen sipariş',
    description: 'Onaylanmış, sevkiyatı tamamlanmamış siparişler.',
    icon: 'ti ti-truck-delivery',
    permission: order,
    suggest: 20,
    load: async (ctx) => ({ value: String((await overview(ctx)).toDeliver), href: `${ctx.url('orders.index')}?status=confirmed` }),
  })
  widgets.define({
    id: 'trend',
    kind: 'chart',
    title: 'Satış eğilimi (TRY)',
    description: 'Son altı ayın satış tutarı.',
    icon: 'ti ti-chart-line',
    permission: 'sales.report.read',
    suggest: 10,
    async load(ctx) {
      const month = ctx.today.slice(0, 7)
      const from = shiftMonth(month, 1 - TREND_MONTHS)
      const { rows } = await ctx.queries.ask(GetSalesSummary, { from: `${from}-01`, to: ctx.today, groupBy: 'month' })
      const total = new Map(rows.map((r) => [r.key, r.totalLocal]))
      const months = Array.from({ length: TREND_MONTHS }, (_, i) => shiftMonth(from, i))
      return {
        look: 'column',
        items: rows.length ? months.map((m) => ({ label: m.split('-').reverse().join('.'), value: Number(total.get(m) ?? 0), text: widgetMoney(total.get(m) ?? '0') })) : [],
        empty: __('Son altı ayda satış yok.'),
        href: ctx.url('reports.summary'),
      }
    },
  })
  widgets.define({
    id: 'top-customers',
    kind: 'chart',
    title: 'Bu ay en çok satılan müşteriler (TRY)',
    description: 'Bu ayın satış tutarına göre ilk müşteriler.',
    icon: 'ti ti-trophy',
    permission: order,
    load: async (ctx) => ({
      look: 'bar',
      items: (await overview(ctx)).topCustomers.map((c) => ({ label: c.name, value: Number(c.totalLocal), text: widgetMoney(c.totalLocal) })),
      empty: __('Bu ay satış yok.'),
    }),
  })
  widgets.define({
    id: 'quotations',
    kind: 'list',
    title: 'Açık teklifler',
    description: 'Yanıt bekleyen teklifler; geçerliliği dolmak üzere olanlar kırmızıdır.',
    icon: 'ti ti-file-invoice',
    permission: order,
    suggest: 50,
    load: async (ctx) => ({
      items: (await overview(ctx)).quotations.map((q) => ({
        title: q.customerName,
        detail: `${q.number} · ${widgetMoney(q.total)} ${q.currencyCode}`,
        href: ctx.url('quotations.show', { id: q.id }),
        note: widgetDate(q.validUntil),
        late: q.expiresSoon,
      })),
      empty: __('Açık teklif yok.'),
      href: ctx.url('quotations.index'),
    }),
  })
}
