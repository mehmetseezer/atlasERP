import { __, numberLocale } from '@atlas/kernel'
import { stateTone, widgetAlarm, widgetDate, type ListWidgetItem, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetProductionOverview, WorkOrderMachine, type WorkOrderDto } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetProductionOverview, {})
const row = (ctx: WidgetContext, d: WorkOrderDto): ListWidgetItem => ({
  title: d.number,
  detail: __('{qtyProduced} / {qtyPlanned} üretildi', { qtyProduced: Number(d.qtyProduced ?? 0).toLocaleString(numberLocale()), qtyPlanned: Number(d.qtyPlanned).toLocaleString(numberLocale()) }),
  href: ctx.url('work-orders.show', { id: d.id }),
  badge: { text: WorkOrderMachine.states.find((s) => s.id === d.status)?.label ?? d.status, tone: stateTone(WorkOrderMachine, d.status) },
  note: widgetDate(d.plannedEnd),
  late: !!d.plannedEnd && d.plannedEnd < ctx.today,
})

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const permission = 'manufacturing.work-order.read'
  widgets.define({
    id: 'today',
    kind: 'list',
    title: 'Bugünkü iş emirleri',
    description: 'Bugün üretimde olması planlanan iş emirleri.',
    icon: 'ti ti-clipboard-check',
    permission,
    suggest: 22,
    load: async (ctx) => ({ items: (await overview(ctx)).today.map((d) => row(ctx, d)), empty: __('Bugün için iş emri yok.'), href: ctx.url('work-orders.index') }),
  })
  widgets.define({
    id: 'late',
    kind: 'stat',
    title: 'Geciken iş emirleri',
    description: 'Planlanan bitişi geçmiş iş emirleri.',
    icon: 'ti ti-clock-exclamation',
    permission,
    suggest: 22,
    async load(ctx) {
      const count = (await overview(ctx)).late.length
      return { value: String(count), tone: widgetAlarm(count, 'danger'), href: ctx.url('work-orders.index') }
    },
  })
  widgets.define({
    id: 'missing',
    kind: 'list',
    title: 'Eksik malzemeli iş emirleri',
    description: 'Malzemesi stokta yetersiz olan iş emirleri.',
    icon: 'ti ti-package',
    permission,
    load: async (ctx) => ({ items: (await overview(ctx)).missing.map((d) => row(ctx, d)), empty: __('Eksik malzemeli iş emri yok.'), href: ctx.url('work-orders.index') }),
  })
  widgets.define({
    id: 'workcenter-load',
    kind: 'chart',
    title: 'İş merkezi yükü (saat)',
    description: 'İş merkezlerinde bekleyen işin süresi.',
    icon: 'ti ti-gauge',
    permission,
    load: async (ctx) => ({
      look: 'bar',
      items: (await overview(ctx)).load.map((w) => ({ label: w.name, value: Number(w.hours), text: Number(w.hours).toLocaleString(numberLocale(), { maximumFractionDigits: 1 }) })),
      empty: __('Bekleyen iş yok.'),
      href: ctx.url('planning-board.show'),
    }),
  })
}
