/** Satış ve pazarlama · Satış yönetimi çalışma alanı: satışçının ve yöneticinin gün başında baktığı sayfa (ADR-0070). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSalesWorkspace, ListBillableOrders, type SalesWorkspaceDto } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../../../application/format.ts'
import type { Todo } from '../signals.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href?: string
  color?: string
  trendLabel?: string
}
const MAX_TODOS = 8
const TONES = ['danger', 'warning', 'info']

function attention(ctx: HttpRequestContext, data: SalesWorkspaceDto, can: { confirm: boolean; release: boolean }): Todo[] {
  const order = (id: string) => ctx.url('orders.show', { id })
  const list = (status: string) => `${ctx.url('orders.index')}?status=${status}`
  const about = (o: { number: string; customerName: string }, detail = '') => [`${o.customerName} · ${o.number}`, detail].filter(Boolean).join(' · ')
  const todos: Todo[] = [
    ...data.lateOrders.map((o): Todo => ({
      tone: 'danger',
      title: __('Teslim {days} gün gecikti', { days: o.daysLate }),
      detail: about(o, __('teslim günü {date}', { date: dmy(o.dueDate) })),
      action: can.confirm ? { text: __('Yeni tarih ver'), href: `${order(o.id)}#promise` } : { text: __('Siparişi aç'), href: order(o.id) },
    })),
    ...data.heldOrders.map((o): Todo => ({
      tone: 'danger',
      title: __('Kredi blokesinde'),
      detail: about(o, `${trMoney(o.totalLocal)} TRY`),
      action: can.release ? { text: __('Karar ver'), href: `${order(o.id)}#release` } : { text: __('Siparişi aç'), href: order(o.id) },
    })),
    ...(can.confirm
      ? data.submittedOrders.map((o): Todo => ({
          tone: 'warning',
          title: __('Onayınızı bekliyor'),
          detail: about(o, `${trMoney(o.totalLocal)} TRY`),
          action: { text: __('İncele'), href: order(o.id) },
        }))
      : []),
    ...data.quotations
      .filter((q) => q.expiresSoon)
      .map((q): Todo => ({
        tone: 'warning',
        title: __('Teklifin süresi doluyor'),
        detail: about(q, __('son gün {date}', { date: dmy(q.validUntil) })),
        action: { text: __('Teklifi aç'), href: ctx.url('quotations.show', { id: q.id }) },
      })),
    ...data.approvalOrders.map((o): Todo => ({
      tone: 'info',
      title: __('Yönetim onayında'),
      detail: about(o, o.reason),
      action: { text: __('Siparişi aç'), href: order(o.id) },
    })),
  ]
  if (data.draftOrders)
    todos.push({
      tone: 'info',
      title: __('{count} taslak sipariş tamamlanmadı', { count: data.draftOrders }),
      detail: can.confirm ? __('Onaylanana kadar mal ayrılmaz ve sevk edilmez.') : __('Onaya göndermediğiniz sipariş işleme girmez.'),
      action: { text: __('Taslaklara bak'), href: list('draft') },
    })
  return todos.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone))
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, billable, canOrder, canQuote, canReport, confirm, release, seesQuotations] = await Promise.all([
    ctx.queries.ask(GetSalesWorkspace, {}),
    ctx.queries.ask(ListBillableOrders, {}),
    ctx.can('sales.order.create'),
    ctx.can('sales.quotation.create'),
    ctx.can('sales.report.read'),
    ctx.can('sales.order.confirm'),
    ctx.can('sales.order.release-hold'),
    ctx.can('sales.quotation.read'),
  ])
  const orders = ctx.url('orders.index')
  const quotations = ctx.url('quotations.index')
  const today = localDate(new Date())
  const tiles: Tile[] = [
    {
      title: __('Bu ay satış (TRY)'),
      value: trMoney(data.monthTotalLocal),
      icon: 'ti ti-chart-bar',
      trendLabel: __('{monthOrderCount} sipariş', { monthOrderCount: data.monthOrderCount }),
      ...(canReport ? { href: ctx.url('reports.summary') } : {}),
    },
    {
      title: confirm ? __('Onayınızı bekleyen') : __('Onay bekleyen'),
      value: String(data.submittedOrders.length),
      icon: 'ti ti-hourglass',
      href: `${orders}?status=submitted`,
      ...(confirm && data.submittedOrders.length ? { color: 'amber' } : {}),
    },
    {
      title: __('Teslimi geciken'),
      value: String(data.lateCount),
      icon: 'ti ti-clock-exclamation',
      href: `${orders}?status=late`,
      ...(data.lateCount ? { color: 'rose' } : {}),
    },
    {
      title: __('Sevk bekleyen'),
      value: String(data.toDeliver),
      icon: 'ti ti-truck-delivery',
      href: `${orders}?status=to_deliver`,
    },
    {
      title: __('Faturalanacak (TRY)'),
      value: trMoney(billable.totalLocal),
      icon: 'ti ti-file-invoice',
      trendLabel: __('{monthOrderCount} sipariş', { monthOrderCount: billable.rows.length }),
      href: ctx.url('billing.index'),
    },
    ...(seesQuotations
      ? [
          {
            title: __('Açık teklif'),
            value: String(data.openQuotations),
            icon: 'ti ti-file-description',
            href: quotations,
            ...(data.followUps.length ? { trendLabel: __('{count} müşteri aranacak', { count: data.followUps.length }) } : {}),
          },
        ]
      : []),
  ]
  // Modül Oluşturucu ile eklenen kayıt türlerinin bağlantıları; modülün kendi sayfaları menüdedir.
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  const todos = attention(ctx, data, { confirm: !!confirm, release: !!release })
  const summary = ctx.url('reports.summary')
  return respond.view('sales::workspace', {
    charts: canReport
      ? [
          { title: __('Bu ay satış, müşteri bazında'), type: 'pareto', table: { src: summary, label: __('Müşteri'), measure: __('Genel toplam (TRY)') } },
          { title: __('Bu yıl satış, ay bazında'), type: 'area', table: { src: `${summary}?groupBy=month&from=${today.slice(0, 4)}-01-01`, label: __('Ay'), measure: __('Genel toplam (TRY)') } },
          { title: __('Bu ay satış, ürün bazında'), type: 'treemap', table: { src: `${summary}?groupBy=product`, label: __('Ürün'), measure: __('Genel toplam (TRY)') } },
          { title: __('Açık siparişler, müşteri bazında'), type: 'donut', table: { src: ctx.url('reports.aging'), label: __('Müşteri'), values: [__('Genel toplam (TRY)')] } },
        ]
      : [],
    tiles,
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    followUps: data.followUps.map((q) => ({ ...q, href: ctx.url('quotations.show', { id: q.id }), date: dmy(q.followUpDate), late: q.followUpDate < today, total: `${trMoney(q.total)} ${q.currencyCode}` })),
    deliveries: data.upcomingDeliveries.map((o) => ({ ...o, href: ctx.url('orders.show', { id: o.id }), date: dmy(o.dueDate), delivery: o.deliveryStatus === 'partial' ? __('Kısmen sevk edildi') : __('Sevk edilmedi') })),
    canOrder,
    canQuote,
    others: links.length ? [{ title: __('Kayıtlar'), links }] : [],
    links: { newOrder: ctx.url('orders.new'), newQuotation: ctx.url('quotations.new'), orders, toDeliver: `${orders}?status=to_deliver` },
  })
}
