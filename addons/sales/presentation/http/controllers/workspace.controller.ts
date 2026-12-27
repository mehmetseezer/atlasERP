/** Satış ve pazarlama · Satış yönetimi çalışma alanı (Modül Kitapçığı sales, "Ekranlar ve menü"). */
import { __ } from '@atlas/kernel'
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
      title: __('Bu ay satış (TRY)'),
      value: trMoney(data.monthTotalLocal),
      icon: 'ti ti-chart-bar',
      trendLabel: __('{monthOrderCount} sipariş', { monthOrderCount: data.monthOrderCount }),
      ...(canReport ? { href: ctx.url('reports.summary') } : {}),
    },
    {
      title: __('Onay bekleyen'),
      value: String(data.pendingApproval),
      icon: 'ti ti-hourglass',
      href: `${orders}?status=pending_approval`,
      highlight: data.pendingApproval > 0,
    },
    {
      title: __('Kredi blokesinde'),
      value: String(data.onHold),
      icon: 'ti ti-lock',
      href: `${orders}?status=on_hold`,
      alert: data.onHold > 0,
    },
    {
      title: __('Sevk bekleyen'),
      value: String(data.toDeliver),
      icon: 'ti ti-truck-delivery',
      href: canReport ? ctx.url('reports.pending') : `${orders}?status=confirmed`,
    },
    {
      title: __('Açık teklif'),
      value: String(data.openQuotations),
      icon: 'ti ti-file-invoice',
      href: ctx.url('quotations.index'),
    },
  ]
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('sales.team.read')) {
    const href = ctx.url('teams.index')
    const count = (await ctx.queries.ask(ListTeams, {})).length
    tiles.push({ title: __('Satış ekipleri'), value: String(count), icon: 'ti ti-users-group', href })
    links.push({ label: __('Satış ekipleri'), href })
  }
  if (await ctx.can('sales.target.read')) {
    const href = ctx.url('targets.index')
    const count = (await ctx.queries.ask(ListTargets, {})).length
    tiles.push({ title: __('Satış hedefleri'), value: String(count), icon: 'ti ti-target', href })
    links.push({ label: __('Satış hedefleri'), href })
  }
  if (await ctx.can('sales.discount-agreement.read')) {
    const href = ctx.url('discount-agreements.index')
    const count = (await ctx.queries.ask(ListDiscountAgreements, {})).length
    tiles.push({ title: __('İskonto anlaşmaları'), value: String(count), icon: 'ti ti-discount-2', href })
    links.push({ label: __('İskonto anlaşmaları'), href })
  }
  // atlas:tiles
  return respond.view('sales::workspace', {
    charts: canReport ? [{ title: __('Bu ay satış, müşteri bazında'), type: 'pareto', table: { src: ctx.url('reports.summary'), label: __('Müşteri'), measure: __('Genel toplam (TRY)') } }, { title: __('Bu yıl satış, ay bazında'), type: 'area', table: { src: `${ctx.url('reports.summary')}?groupBy=month&from=${new Date().getFullYear()}-01-01`, label: __('Ay'), measure: __('Genel toplam (TRY)') } }, { title: __('Bu ay satış, ürün bazında'), type: 'treemap', table: { src: `${ctx.url('reports.summary')}?groupBy=product`, label: __('Ürün'), measure: __('Genel toplam (TRY)') } }, { title: __('Açık siparişler, müşteri bazında'), type: 'donut', table: { src: ctx.url('reports.aging'), label: __('Müşteri'), values: [__('Genel toplam (TRY)')] } }] : [],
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
        title: __('Belgeler'),
        links: [
          { label: __('Satış siparişleri'), href: orders },
          { label: __('Satış teklifleri'), href: ctx.url('quotations.index') },
          { label: __('İade siparişleri'), href: ctx.url('returns.index') },
        ],
      },
      ...(canReport
        ? [
            {
              title: __('Raporlar'),
              links: reportTabs(ctx, '').map((t) => ({ label: t.label, href: t.href })),
            },
          ]
        : []),
      {
        title: __('Ana veriler'),
        links: [{ label: __('Müşteri ticari ayarları'), href: ctx.url('terms.index') }],
      },
      ...(links.length ? [{ title: __('Diğer kayıtlar'), links }] : []),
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
