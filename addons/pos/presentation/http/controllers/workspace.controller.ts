/** Perakende satış · Çalışma alanı: bugünün satışı, açık vardiyalar, aktarım bekleyenler ve kontrol edilecek fişler. */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetPosOverview } from '../../../contracts/index.ts'
import { dmy, moment, money } from '../format.ts'
// atlas:imports

const LINKS = [
  ['pos.terminal.sell', 'terminal.index', 'Kasa ekranı'],
  ['pos.shift.read', 'shifts.index', 'Vardiyalar'],
  ['pos.receipt.read', 'receipts.index', 'Fişler'],
  ['pos.gift-card.read', 'gift-cards.index', 'Hediye çekleri'],
  ['pos.report.read', 'reports.index', 'Perakende raporları'],
  ['pos.store.read', 'stores.index', 'Mağazalar'],
  ['pos.register.read', 'registers.index', 'Kasalar ve ÖKC'],
  ['pos.cashier.read', 'cashiers.index', 'Kasiyer yetkileri'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, allowed] = await Promise.all([ctx.queries.ask(GetPosOverview, {}), Promise.all(LINKS.map(([permission]) => ctx.can(permission)))])
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  const shiftUrl = (id: string) => ctx.url('shifts.show', { id })
  const tiles: WorkspaceTile[] = data
    ? [
        { title: 'Bugünkü satış (TL)', value: money(data.today.sales), icon: 'ti ti-cash', href: ctx.url('receipts.index') },
        { title: 'Bugünkü satış fişi', value: data.today.receipts.toLocaleString('tr-TR'), icon: 'ti ti-receipt', href: ctx.url('receipts.index') },
        { title: 'Bugünkü iade (TL)', value: money(data.today.returns), icon: 'ti ti-arrow-back-up', href: ctx.url('receipts.index') },
        { title: 'Açık vardiya', value: String(data.openShifts.length), icon: 'ti ti-clock', href: '#open' },
        { title: 'Aktarılmayan vardiya', value: String(data.waiting.length), icon: 'ti ti-alert-triangle', href: '#waiting', alert: data.waiting.length > 0 },
        { title: 'Kontrol edilecek fiş', value: String(data.review.length), icon: 'ti ti-zoom-check', href: '#review', highlight: data.review.length > 0 },
      ]
    : []
  // atlas:tiles
  return respond.view('pos::workspace', {
    workspace: {
      title: 'Perakende satış',
      groups: [{ caption: 'Kasa', items: allowed[0] ? [{ text: 'Kasa ekranı', icon: 'ti ti-cash-register', variant: 'primary', href: ctx.url('terminal.index') }] : [] }],
      tiles,
      lists: data
        ? [
            workspaceList(
              'waiting',
              'Finansa aktarılmayan vardiyalar',
              ['Vardiya', 'Kasa', 'Durum'],
              data.waiting,
              (s) => ({ href: shiftUrl(s.id), cells: [s.number, s.register, s.error || 'Aktarılıyor'] }),
              { more: ctx.url('shifts.index'), empty: 'Bütün vardiyalar finansa aktarıldı.' }
            ),
            workspaceList(
              'open',
              'Açık vardiyalar',
              ['Vardiya', 'Kasa', 'Kasiyer', 'Açılış'],
              data.openShifts,
              (s) => ({ href: shiftUrl(s.id), cells: [s.number, s.register, s.cashier, moment(s.openedAt)] }),
              { more: ctx.url('shifts.index'), empty: 'Açık vardiya yok.' }
            ),
            workspaceList(
              'review',
              'Kontrol edilecek fişler',
              ['Fiş', 'Tarih', 'Neden'],
              data.review,
              (r) => ({ href: ctx.url('receipts.show', { id: r.id }), cells: [r.number, dmy(r.on), r.note] }),
              { more: ctx.url('receipts.index'), empty: 'Kontrol edilecek fiş yok.' }
            ),
          ]
        : [],
      charts: (await ctx.can('pos.report.read')) ? [['Saatlik satış', 'hours', 'column'], ['Ödeme yöntemi dağılımı', 'payments', 'donut'], ['En çok satan ürünler', 'products', 'pareto'], ['Kasiyer performansı', 'cashiers', 'bar']].map(([title, kind, type]) => ({ title, type, table: { src: `${ctx.url('reports.index')}?kind=${kind}` } })) : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
