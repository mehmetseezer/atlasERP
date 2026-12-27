import { __, numberLocale } from '@atlas/kernel'
import { widgetDate, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetFleetOverview, type AttentionDto } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetFleetOverview, {})
const isLate = (a: AttentionDto) => (a.daysLeft !== null && a.daysLeft < 0) || (a.kmLeft !== null && a.kmLeft < 0)
/** Tarihi olmayan servis km eşiğiyle izlenir. */
const dueText = (a: AttentionDto) => widgetDate(a.date) || (a.kmLeft === null ? '' : `${a.kmLeft.toLocaleString(numberLocale())} km`)

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  const workspace = 'fleet.workspace.read'
  widgets.define({
    id: 'attention',
    kind: 'list',
    title: 'Araç takvimi',
    description: 'Süresi yaklaşan ya da geçen muayene, sigorta, vergi ve servisler.',
    icon: 'ti ti-car',
    permission: [workspace, 'fleet.compliance.read'],
    suggest: 34,
    async load(ctx) {
      const { compliance, services } = await overview(ctx)
      const rows = (list: readonly AttentionDto[] | null, route: string) =>
        (list ?? []).map((a) => ({ title: `${a.plate} · ${a.label}`, href: ctx.url(route, { id: a.id }), note: dueText(a), late: isLate(a) }))
      return {
        items: [...rows(compliance, 'compliances.show'), ...rows(services, 'services.show')].sort((a, b) => Number(b.late) - Number(a.late)),
        empty: __('Yaklaşan takip ya da servis yok.'),
        href: ctx.url('compliances.calendar'),
      }
    },
  })
  widgets.define({
    id: 'fuel',
    kind: 'stat',
    title: 'Bu ay yakıt (TL)',
    description: 'Bu ayın yakıt kayıtlarının toplam tutarı.',
    icon: 'ti ti-gas-station',
    permission: [workspace, 'fleet.fuel-log.read'],
    load: async (ctx) => ({ value: widgetMoney((await overview(ctx)).fuelThisMonth ?? '0'), href: ctx.url('fuel-logs.index') }),
  })
  widgets.define({
    id: 'vehicles',
    kind: 'stat',
    title: 'Kullanımdaki araç',
    description: 'Kullanımda olan ve serviste bulunan araçlar.',
    icon: 'ti ti-steering-wheel',
    permission: [workspace, 'fleet.vehicle.read'],
    async load(ctx) {
      const { vehicles } = await overview(ctx)
      return { value: String(vehicles?.active ?? 0), note: __('{inService} araç serviste', { inService: vehicles?.inService ?? 0 }), href: ctx.url('vehicles.index') }
    },
  })
}
