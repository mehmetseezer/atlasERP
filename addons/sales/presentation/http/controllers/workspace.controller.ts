/** Satış ve pazarlama · Satış yönetimi çalışma alanı (Modül Kitapçığı sales, "Ekranlar ve menü"). */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetSalesWorkspace } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../../../application/format.ts'
import { reportTabs } from './reports.controller.ts'
// atlas:imports


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canOrder, canQuote, canReport] = await Promise.all([
    ctx.queries.ask(GetSalesWorkspace, {}),
    ctx.can('sales.order.create'),
    ctx.can('sales.quotation.create'),
    ctx.can('sales.report.read'),
  ])
  const orders = ctx.url('orders.index')
  const tiles: WorkspaceTile[] = [
    {
      title: 'Bu ay satış (TRY)',
      value: trMoney(data.monthTotalLocal),
      icon: 'ti ti-chart-bar',
      trendLabel: `${data.monthOrderCount} sipariş`,
      ...(canReport ? { href: ctx.url('reports.summary') } : {}),
    },
    {
      title: 'Onay bekleyen',
      value: String(data.pendingApproval),
      icon: 'ti ti-hourglass',
      href: '#approval',
      highlight: data.pendingApproval > 0,
    },
    {
      title: 'Kredi blokesinde',
      value: String(data.onHold),
      icon: 'ti ti-lock',
      href: '#held',
      alert: data.onHold > 0,
    },
    {
      title: 'Sevk bekleyen',
      value: String(data.toDeliver),
      icon: 'ti ti-truck-delivery',
      href: canReport ? ctx.url('reports.pending') : `${orders}?status=confirmed`,
    },
    {
      title: 'Açık teklif',
      value: String(data.openQuotations),
      icon: 'ti ti-file-invoice',
      href: '#quotations',
    },
  ]
  const links: Array<{ label: string; href: string }> = []
  for (const [permission, route, label] of [
    ['sales.team.read', 'teams.index', 'Satış ekipleri'],
    ['sales.target.read', 'targets.index', 'Satış hedefleri'],
    ['sales.discount-agreement.read', 'discount-agreements.index', 'İskonto anlaşmaları'],
  ] as const)
    if (await ctx.can(permission)) links.push({ label, href: ctx.url(route) })
  // atlas:tiles
  const orderHeads = ['Sipariş', 'Müşteri', 'Neden', '#Tutar (TRY)']
  const orderRow = (o: (typeof data.heldOrders)[number]) => ({
    href: ctx.url('orders.show', { id: o.id }),
    cells: [o.number, o.customerName, o.reason, trMoney(o.totalLocal)],
  })
  return respond.view('sales::workspace', {
    workspace: {
      title: 'Satış yönetimi',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...(canOrder ? [{ text: 'Yeni sipariş', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('orders.new') }] : []),
            ...(canQuote ? [{ text: 'Yeni teklif', icon: 'ti ti-file-invoice', href: ctx.url('quotations.new') }] : []),
          ],
        },
      ],
      tiles,
      lists: [
        workspaceList('approval', 'Onay bekleyen siparişler', orderHeads, data.approvalOrders, orderRow, {
          count: data.pendingApproval,
          more: `${orders}?status=pending_approval`,
          empty: 'İskonto ya da tutar kuralı nedeniyle onaya düşen sipariş yok.',
        }),
        workspaceList('held', 'Kredi blokesindekiler', orderHeads, data.heldOrders, orderRow, {
          count: data.onHold,
          more: `${orders}?status=on_hold`,
          empty: 'Kredi limitini aştığı için bekleyen sipariş yok.',
        }),
        workspaceList(
          'quotations',
          'Açık teklifler',
          ['Teklif', 'Müşteri', 'Geçerlilik', '#Genel toplam'],
          data.quotations,
          (q) => ({
            href: ctx.url('quotations.show', { id: q.id }),
            cells: [q.number, q.customerName, q.expiresSoon ? { text: `${dmy(q.validUntil)} doluyor`, badge: 'warning' } : dmy(q.validUntil), `${trMoney(q.total)} ${q.currencyCode}`],
          }),
          { count: data.openQuotations, more: ctx.url('quotations.index'), empty: 'Taslak ya da gönderilmiş teklif yok.' }
        ),
        workspaceList(
          'top',
          'Bu ayın ilk 5 müşterisi',
          ['Müşteri', '#Sipariş', '#Tutar (TRY)'],
          data.topCustomers,
          (c) => ({ href: `/contacts/partners/${c.customerId}`, cells: [{ text: c.name, note: c.code }, String(c.orderCount), trMoney(c.totalLocal)] }),
          { ...(canReport ? { more: ctx.url('reports.summary') } : {}), empty: 'Bu ay onaylanan sipariş yok.' }
        ),
      ],
      charts: canReport ? [{ title: 'Bu ay satış, müşteri bazında', type: 'pareto', table: { src: ctx.url('reports.summary'), label: 'Müşteri', measure: 'Genel toplam (TRY)' } }, { title: 'Bu yıl satış, ay bazında', type: 'area', table: { src: `${ctx.url('reports.summary')}?groupBy=month&from=${new Date().getFullYear()}-01-01`, label: 'Ay', measure: 'Genel toplam (TRY)' } }, { title: 'Bu ay satış, ürün bazında', type: 'treemap', table: { src: `${ctx.url('reports.summary')}?groupBy=product`, label: 'Ürün', measure: 'Genel toplam (TRY)' } }, { title: 'Açık siparişler, müşteri bazında', type: 'donut', table: { src: ctx.url('reports.aging'), label: 'Müşteri', values: ['Genel toplam (TRY)'] } }] : [],
      links: [
        {
          title: 'Belgeler',
          links: [
            { label: 'Satış siparişleri', href: orders },
            { label: 'Satış teklifleri', href: ctx.url('quotations.index') },
            { label: 'İade siparişleri', href: ctx.url('returns.index') },
          ],
        },
        ...(canReport
          ? [
              {
                title: 'Raporlar',
                links: reportTabs(ctx, '').map((t) => ({ label: t.label, href: t.href })),
              },
            ]
          : []),
        {
          title: 'Ana veriler',
          links: [{ label: 'Müşteri ticari ayarları', href: ctx.url('terms.index') }],
        },
        ...(links.length ? [{ title: 'Diğer kayıtlar', links }] : []),
      ],
    },
  })
}
