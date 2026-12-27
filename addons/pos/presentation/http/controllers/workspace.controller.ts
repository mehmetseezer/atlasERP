/** Perakende satış · Çalışma alanı: bugünün satışı, açık vardiyalar, aktarım bekleyenler ve kontrol edilecek fişler. */
import { __, translated, numberLocale } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPosOverview } from '../../../contracts/index.ts'
import { dmy, moment, money } from '../format.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const LINKS = translated([
  ['pos.terminal.sell', 'terminal.index', 'Kasa ekranı'],
  ['pos.shift.read', 'shifts.index', 'Vardiyalar'],
  ['pos.receipt.read', 'receipts.index', 'Fişler'],
  ['pos.gift-card.read', 'gift-cards.index', 'Hediye çekleri'],
  ['pos.report.read', 'reports.index', 'Perakende raporları'],
  ['pos.store.read', 'stores.index', 'Mağazalar'],
  ['pos.register.read', 'registers.index', 'Kasalar ve ÖKC'],
  ['pos.cashier.read', 'cashiers.index', 'Kasiyer yetkileri'],
] as const)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, allowed] = await Promise.all([ctx.queries.ask(GetPosOverview, {}), Promise.all(LINKS.map(([permission]) => ctx.can(permission)))])
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  const shiftUrl = (id: string) => ctx.url('shifts.show', { id })
  const tiles: Tile[] = data
    ? [
        { title: __('Bugünkü satış (TL)'), value: money(data.today.sales), icon: 'ti ti-cash', href: ctx.url('receipts.index') },
        { title: __('Bugünkü satış fişi'), value: data.today.receipts.toLocaleString(numberLocale()), icon: 'ti ti-receipt', href: ctx.url('receipts.index') },
        { title: __('Bugünkü iade (TL)'), value: money(data.today.returns), icon: 'ti ti-arrow-back-up', href: ctx.url('receipts.index') },
        { title: __('Açık vardiya'), value: String(data.openShifts.length), icon: 'ti ti-clock', href: ctx.url('shifts.index') },
      ]
    : []
  // atlas:tiles
  return respond.view('pos::workspace', {
    charts: (await ctx.can('pos.report.read')) ? [[__('Saatlik satış'), 'hours', 'column'], [__('Ödeme yöntemi dağılımı'), 'payments', 'donut'], [__('En çok satan ürünler'), 'products', 'pareto'], [__('Kasiyer performansı'), 'cashiers', 'bar']].map(([title, kind, type]) => ({ title, type, table: { src: `${ctx.url('reports.index')}?kind=${kind}` } })) : [],
    tiles,
    openShifts: (data?.openShifts ?? []).map((s) => ({ ...s, href: shiftUrl(s.id), openedAt: moment(s.openedAt) })),
    waiting: (data?.waiting ?? []).map((s) => ({ ...s, href: shiftUrl(s.id) })),
    review: (data?.review ?? []).map((r) => ({ ...r, href: ctx.url('receipts.show', { id: r.id }), on: dmy(r.on) })),
    terminalUrl: allowed[0] ? ctx.url('terminal.index') : '',
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
