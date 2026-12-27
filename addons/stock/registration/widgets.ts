import { __ } from '@atlas/kernel'
import { widgetDate, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetExpiryReport, ListTransfers } from '../contracts/index.ts'

const OPEN = ['draft', 'waiting', 'ready']
const EXPIRY_DAYS = 30
const open = async (ctx: WidgetContext) => (await ctx.queries.ask(ListTransfers, {})).filter((t) => OPEN.includes(t.status))

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const transfer = 'stock.transfer.read'
  widgets.define({
    id: 'deliveries-today',
    kind: 'stat',
    title: 'Bugün sevk edilecek',
    description: 'Hazır olan ve planlanan günü gelmiş sevkiyatlar.',
    icon: 'ti ti-truck-delivery',
    permission: transfer,
    suggest: 16,
    load: async (ctx) => ({
      value: String((await open(ctx)).filter((t) => t.type === 'delivery' && t.status === 'ready' && t.scheduledDate <= ctx.today).length),
      href: `${ctx.url('deliveries.index')}?status=ready`,
    }),
  })
  widgets.define({
    id: 'receipts-pending',
    kind: 'stat',
    title: 'Bekleyen mal kabul',
    description: 'Teslim alınmayı bekleyen mal kabuller ve iadeler.',
    icon: 'ti ti-inbox',
    permission: transfer,
    suggest: 30,
    load: async (ctx) => ({
      value: String((await open(ctx)).filter((t) => (t.type === 'receipt' || t.type === 'return_in') && t.status !== 'draft').length),
      href: `${ctx.url('receipts.index')}?status=ready`,
    }),
  })
  widgets.define({
    id: 'late-transfers',
    kind: 'list',
    title: 'Geciken transferler',
    description: 'Planlanan günü geçmiş sevkiyat, mal kabul ve iç transferler.',
    icon: 'ti ti-clock-exclamation',
    permission: transfer,
    suggest: 30,
    load: async (ctx) => ({
      items: (await open(ctx))
        .filter((t) => t.scheduledDate < ctx.today)
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
        .map((t) => ({ title: t.number || __('Taslak transfer'), detail: [t.sourceNo, `${t.fromLocationPath} → ${t.toLocationPath}`].filter(Boolean).join(' · '), href: ctx.url('transfers.show', { id: t.id }), note: widgetDate(t.scheduledDate), late: true })),
      empty: __('Geciken transfer yok.'),
    }),
  })
  widgets.define({
    id: 'expiring-lots',
    kind: 'list',
    title: 'Son kullanma tarihi yaklaşanlar',
    description: '30 gün içinde tarihi dolacak ya da dolmuş lotlar.',
    icon: 'ti ti-calendar-event',
    permission: 'stock.move.read',
    load: async (ctx) => ({
      items: (await ctx.queries.ask(GetExpiryReport, { withinDays: EXPIRY_DAYS })).map((r) => ({
        title: r.variantName,
        detail: `${r.lotCode} · ${r.locationPath}`,
        note: r.daysLeft < 0 ? __('{daysLeft} gün geçti', { daysLeft: -r.daysLeft }) : __('{daysLeft} gün', { daysLeft: r.daysLeft }),
        late: r.daysLeft < 0,
      })),
      empty: __('Tarihi yaklaşan lot yok.'),
      href: ctx.url('reports.expiry'),
    }),
  })
}
