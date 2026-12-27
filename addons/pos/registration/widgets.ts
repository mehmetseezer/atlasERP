import { __ } from '@atlas/kernel'
import { widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetPosOverview } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetPosOverview, {})

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const workspace = 'pos.workspace.read'
  widgets.define({
    id: 'today-sales',
    kind: 'stat',
    title: 'Bugünkü mağaza satışı (TRY)',
    description: 'Bugünün perakende satışı ve fiş sayısı.',
    icon: 'ti ti-cash-register',
    permission: [workspace, 'pos.receipt.read'],
    suggest: 11,
    async load(ctx) {
      const today = (await overview(ctx))?.today
      return { value: widgetMoney(today?.sales ?? '0'), note: __('{receipts} fiş', { receipts: today?.receipts ?? 0 }), href: ctx.url('receipts.index') }
    },
  })
  widgets.define({
    id: 'open-shifts',
    kind: 'list',
    title: 'Açık vardiyalar',
    description: 'Şu anda açık olan kasalar ve kasiyerleri.',
    icon: 'ti ti-clock',
    permission: [workspace, 'pos.shift.read'],
    suggest: 32,
    load: async (ctx) => ({
      items: ((await overview(ctx))?.openShifts ?? []).map((s) => ({ title: s.register, detail: `${s.number} · ${s.cashier}`, href: ctx.url('shifts.show', { id: s.id }) })),
      empty: __('Açık vardiya yok.'),
      href: ctx.url('shifts.index'),
    }),
  })
}
