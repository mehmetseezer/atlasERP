/** Satış ve pazarlama · Satış yönetimi çalışma alanı (Modül Kitapçığı sales, "Ekranlar ve menü"). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSalesWorkspace, ListDiscountAgreements, ListTargets, ListTeams } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../../../application/format.ts'
import { reportTabs } from './reports.controller.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href?: string
  highlight?: boolean
  alert?: boolean
  trendLabel?: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canOrder, canQuote, canReport] = await Promise.all([
    ctx.queries.ask(GetSalesWorkspace, {}),
    ctx.can('sales.order.create'),
    ctx.can('sales.quotation.create'),
    ctx.can('sales.report.read'),
  ])
  const orders = ctx.url('orders.index')
  const tiles: Tile[] = [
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
      href: `${orders}?status=pending_approval`,
      highlight: data.pendingApproval > 0,
    },
    {
      title: 'Kredi blokesinde',
      value: String(data.onHold),
      icon: 'ti ti-lock',
      href: `${orders}?status=on_hold`,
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
      href: ctx.url('quotations.index'),
    },
  ]
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('sales.team.read')) {
    const href = ctx.url('teams.index')
    const count = (await ctx.queries.ask(ListTeams, {})).length
    tiles.push({ title: 'Satış ekipleri', value: String(count), icon: 'ti ti-users-group', href })
    links.push({ label: 'Satış ekipleri', href })
  }
  if (await ctx.can('sales.target.read')) {
    const href = ctx.url('targets.index')
    const count = (await ctx.queries.ask(ListTargets, {})).length
    tiles.push({ title: 'Satış hedefleri', value: String(count), icon: 'ti ti-target', href })
    links.push({ label: 'Satış hedefleri', href })
  }
  if (await ctx.can('sales.discount-agreement.read')) {
    const href = ctx.url('discount-agreements.index')
    const count = (await ctx.queries.ask(ListDiscountAgreements, {})).length
    tiles.push({ title: 'İskonto anlaşmaları', value: String(count), icon: 'ti ti-discount-2', href })
    links.push({ label: 'İskonto anlaşmaları', href })
  }
  // atlas:tiles
  return respond.view('sales::workspace', {
    charts: canReport ? [{ title: 'Bu ay satış, müşteri bazında', type: 'pareto', table: { src: ctx.url('reports.summary'), label: 'Müşteri', measure: 'Genel toplam (TRY)' } }, { title: 'Bu yıl satış, ay bazında', type: 'area', table: { src: `${ctx.url('reports.summary')}?groupBy=month&from=${new Date().getFullYear()}-01-01`, label: 'Ay', measure: 'Genel toplam (TRY)' } }, { title: 'Bu ay satış, ürün bazında', type: 'treemap', table: { src: `${ctx.url('reports.summary')}?groupBy=product`, label: 'Ürün', measure: 'Genel toplam (TRY)' } }, { title: 'Açık siparişler, müşteri bazında', type: 'donut', table: { src: ctx.url('reports.aging'), label: 'Müşteri', values: ['Genel toplam (TRY)'] } }] : [],
    data: {
      ...data,
      heldOrders: data.heldOrders.map((o) => ({ ...o, total: trMoney(o.totalLocal) })),
      approvalOrders: data.approvalOrders.map((o) => ({ ...o, total: trMoney(o.totalLocal) })),
      quotations: data.quotations.map((q) => ({ ...q, until: dmy(q.validUntil), totalText: trMoney(q.total) })),
      topCustomers: data.topCustomers.map((c) => ({ ...c, total: trMoney(c.totalLocal) })),
    },
    canOrder,
    canQuote,
    tiles,
    sideLinks: [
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
    links: {
      newOrder: ctx.url('orders.new'),
      newQuotation: ctx.url('quotations.new'),
      order: (id: string) => ctx.url('orders.show', { id }),
      quotation: (id: string) => ctx.url('quotations.show', { id }),
      customer: (id: string) => `/contacts/partners/${id}`,
    },
  })
}
