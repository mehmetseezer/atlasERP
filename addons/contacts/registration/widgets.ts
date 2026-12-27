import { __, numberLocale } from '@atlas/kernel'
import { type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetPartnerWorkspace } from '../contracts/index.ts'

const overview = (ctx: WidgetContext) => ctx.queries.ask(GetPartnerWorkspace, {})

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni cari', route: 'partners.new', order: 70 })
  const permission = 'contacts.partner.read'
  widgets.define({
    id: 'partners',
    kind: 'stat',
    title: 'Etkin cari',
    description: 'Etkin cari sayısı ve bu ay açılanlar.',
    icon: 'ti ti-address-book',
    permission,
    async load(ctx) {
      const { total, counts } = await overview(ctx)
      return { value: total.toLocaleString(numberLocale()), note: __('bu ay {newThisMonth} yeni', { newThisMonth: counts.newThisMonth }), href: ctx.url('partners.index') }
    },
  })
  widgets.define({
    id: 'risky',
    kind: 'list',
    title: 'Riskli cariler',
    description: 'İzlemedeki ve bloke edilen cariler.',
    icon: 'ti ti-shield',
    permission,
    load: async (ctx) => ({
      items: (await overview(ctx)).risky.map((p) => ({
        title: p.name,
        detail: p.code,
        href: ctx.url('partners.show', { id: p.id }),
        badge: p.riskStatus === 'blocked' ? { text: __('Bloke'), tone: 'danger' as const } : { text: __('İzlemede'), tone: 'warning' as const },
      })),
      empty: __('Riskli cari yok.'),
      href: ctx.url('workspace.index'),
    }),
  })
}
