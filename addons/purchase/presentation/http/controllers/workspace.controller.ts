/** Satın alma · Çalışma alanı: satın almacının gün başında baktığı sayfa (Modül Kitapçığı 15.7, ADR-0072). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPurchaseWorkspace,
  ListAgreements,
  ListBillablePurchaseOrders,
  ListPurchaseRequisitions,
  ListReorderSuggestions,
  ListRequisitionPool,
  ListRfqs,
  type PurchaseWorkspaceDto,
} from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
import { addDays, type Todo } from '../signals.ts'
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

function orderTopics(ctx: HttpRequestContext, data: PurchaseWorkspaceDto, can: { update: boolean }): Todo[] {
  const order = (id: string) => ctx.url('orders.show', { id })
  const open = (id: string) => ({ text: __('Siparişi aç'), href: order(id) })
  const about = (o: { number: string; supplierName: string }, detail = '') => [`${o.supplierName} · ${o.number}`, detail].filter(Boolean).join(' · ')
  return [
    ...data.lateOrders.map((o): Todo => ({
      tone: 'danger',
      title: __('Teslim {days} gün gecikti', { days: o.daysLate }),
      detail: about(o, __('teslim günü {date}', { date: dmy(o.dueDate) })),
      action: can.update ? { text: __('Yeni günü yaz'), href: `${order(o.id)}#acknowledge` } : open(o.id),
    })),
    ...data.unsentOrders.map((o): Todo => ({
      tone: 'warning',
      title: __('Tedarikçiye gönderilmedi'),
      detail: about(o, `${trMoney(o.total)} ${o.currencyCode}`),
      action: { text: __('Gönder'), href: `${order(o.id)}#email` },
    })),
    ...data.unacknowledgedOrders.map((o): Todo => ({
      tone: 'warning',
      title: __('Tedarikçi teyit etmedi'),
      detail: about(o, __('{date} iletildi', { date: dmy(o.sentAt) })),
      action: can.update ? { text: __('Teyidi yaz'), href: `${order(o.id)}#acknowledge` } : open(o.id),
    })),
    ...data.approvalOrders.map((o): Todo => ({ tone: 'info', title: __('Yönetim onayında'), detail: about(o, `${trMoney(o.total)} ${o.currencyCode}`), action: open(o.id) })),
    ...(data.openMismatches
      ? [{ tone: 'danger' as const, title: __('{count} fatura farkı karar bekliyor', { count: data.openMismatches }), detail: __('Faturadaki miktar ya da fiyat siparişle tutmuyor.'), action: { text: __('Farklara bak'), href: ctx.url('match.index') } }]
      : []),
    ...(data.draftOrders
      ? [{ tone: 'info' as const, title: __('{count} taslak sipariş tamamlanmadı', { count: data.draftOrders }), detail: __('Onaylanana kadar tedarikçiye gitmez.'), action: { text: __('Taslaklara bak'), href: `${ctx.url('orders.index')}?status=draft` } }]
      : []),
  ]
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [seesRequests, approves, creates, seesRfqs, seesAgreements, seesOrders, update, canReport, canRequest] = await Promise.all(
    (['requisition.read', 'requisition.approve', 'order.create', 'rfq.read', 'agreement.read', 'order.read', 'order.update', 'report.read', 'requisition.create'] as const).map((p) => ctx.can(`purchase.${p}`))
  )
  const today = localDate(new Date())
  const orders = ctx.url('orders.index')
  const tiles: Tile[] = []
  const todos: Todo[] = []
  const [data, billable, pool, awaiting, suggestions, rfqs, agreements] = await Promise.all([
    seesOrders ? ctx.queries.ask(GetPurchaseWorkspace, {}) : null,
    seesOrders ? ctx.queries.ask(ListBillablePurchaseOrders, {}) : null,
    creates ? ctx.queries.ask(ListRequisitionPool, {}) : null,
    seesRequests && approves ? ctx.queries.ask(ListPurchaseRequisitions, { awaitingDecision: true }) : null,
    seesRequests ? ctx.queries.ask(ListReorderSuggestions, { status: 'open' }) : null,
    seesRfqs ? ctx.queries.ask(ListRfqs, {}) : null,
    // Bitişine 30 gün veya daha az kalan etkin sözleşmeler
    seesAgreements ? ctx.queries.ask(ListAgreements, { status: 'active' }) : null,
  ])
  if (awaiting) {
    const href = `${ctx.url('requisitions.index')}?status=awaiting`
    tiles.push({ title: __('Onayımı bekleyen talepler'), value: String(awaiting.length), icon: 'ti ti-clipboard-check', href, ...(awaiting.length ? { color: 'amber' } : {}) })
    for (const r of awaiting)
      todos.push({ tone: 'warning', title: __('Talep onayınızı bekliyor'), detail: [r.requestedByName, r.number, r.neededBy ? __('ihtiyaç {date}', { date: dmy(r.neededBy) }) : ''].filter(Boolean).join(' · '), action: { text: __('İncele'), href: ctx.url('requisitions.show', { id: r.id }) } })
  }
  if (pool) {
    const ready = pool.filter((l) => !l.rfq)
    const urgent = ready.filter((l) => l.neededBy && l.neededBy <= addDays(today, 7)).length
    const href = ctx.url('pool.index')
    tiles.push({ title: __('Satın alınacak talep satırı'), value: String(ready.length), icon: 'ti ti-shopping-cart', href, ...(urgent ? { color: 'amber', trendLabel: __('{count} satır bir hafta içinde gerekli', { count: urgent }) } : {}) })
    if (ready.length)
      todos.push({ tone: urgent ? 'warning' : 'info', title: __('{count} talep satırı sipariş bekliyor', { count: ready.length }), detail: urgent ? __('{count} satır bir hafta içinde gerekli', { count: urgent }) : __('Tedarikçiye göre birleştirip siparişe çevirin.'), action: { text: __('Siparişe çevir'), href } })
  }
  if (data && billable) {
    todos.push(...orderTopics(ctx, data, { update: !!update }))
    tiles.push(
      { title: __('Teslimi geciken'), value: String(data.lateOrders.length), icon: 'ti ti-clock-exclamation', href: `${orders}?status=late`, ...(data.lateOrders.length ? { color: 'rose' } : {}) },
      { title: __('Mal bekleyen sipariş'), value: String(data.toReceive), icon: 'ti ti-truck-delivery', href: `${orders}?status=to_receive` },
      { title: __('Faturası beklenen (TRY)'), value: trMoney(billable.totalLocal), icon: 'ti ti-file-invoice', trendLabel: __('{count} sipariş', { count: billable.rows.length }), href: ctx.url('billing.index') },
      { title: __('Bu ay alım (TRY)'), value: trMoney(data.monthTotalLocal), icon: 'ti ti-chart-bar', trendLabel: __('{count} sipariş', { count: data.monthOrderCount }), ...(canReport ? { href: ctx.url('reports.index') } : {}) }
    )
  }
  for (const r of rfqs ?? []) {
    const href = ctx.url('rfqs.show', { id: r.id })
    const open = r.status === 'sent' || r.status === 'bids_received'
    if (!open) continue
    const passed = !!r.deadline && r.deadline < today
    if (r.bidCount && (passed || r.bidCount === r.supplierIds.length)) todos.push({ tone: 'warning', title: __('Teklifler karşılaştırılmayı bekliyor'), detail: `${r.number} · ${__('{received}/{asked} teklif', { received: r.bidCount, asked: r.supplierIds.length })}`, action: { text: __('Karşılaştır'), href: `${href}#comparison` } })
    else if (passed) todos.push({ tone: 'warning', title: __('Son gün geçti, teklif gelmedi'), detail: `${r.number} · ${r.supplierNames.join(', ')}`, action: { text: __('Teklif isteğini aç'), href } })
  }
  const expiring = (agreements ?? []).filter((a) => a.daysLeft !== null && a.daysLeft <= 30)
  if (expiring.length) tiles.push({ title: __('Süresi dolacak sözleşmeler'), value: String(expiring.length), icon: 'ti ti-calendar', href: `${ctx.url('agreements.index')}?status=active`, color: 'amber' })
  if (suggestions) tiles.push({ title: __('İkmal önerileri'), value: String(suggestions.length), icon: 'ti ti-package', href: ctx.url('reorder.index') })
  // Modül Oluşturucu ile eklenen kayıt türlerinin bağlantıları; modülün kendi sayfaları menüdedir.
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  todos.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone))
  const summary = ctx.url('reports.index')
  return respond.view('purchase::workspace', {
    charts: canReport ? [{ title: __('Alım tutarı, tedarikçi bazında'), type: 'pareto', table: { src: summary, label: __('Tedarikçi'), values: [__('Tutar (TL, KDV dahil)')] } }] : [],
    tiles,
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    upcoming: (data?.upcoming ?? []).map((o) => ({ ...o, href: ctx.url('orders.show', { id: o.id }), date: dmy(o.dueDate), state: o.partial ? __('Kısmen geldi') : o.acknowledged ? __('Teyit etti') : __('Teyit yok') })),
    canOrder: creates,
    canRequest,
    others: links.length ? [{ title: __('Kayıtlar'), links }] : [],
    links: { newOrder: ctx.url('orders.new'), newRequest: ctx.url('requisitions.new'), orders, toReceive: `${orders}?status=to_receive` },
  })
}
