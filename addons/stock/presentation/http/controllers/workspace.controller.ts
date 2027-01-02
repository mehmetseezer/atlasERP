/** Stok yönetimi · Depo çalışma alanı: depocunun gün başında baktığı sayfa; önce ilgilenilecek işler, sonra gidişat (ADR-0077). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetExpiryReport, ListAdjustments, ListCounts, ListReplenishment, ListStockSummary, ListTransfers, type TransferSummaryDto } from '../../../contracts/index.ts'
import { partnerNames } from '../owners.ts'
import { daysLate, dmy, type Todo } from '../signals.ts'
import { TYPE_LABEL } from './transfers.controller.ts'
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
/** Aynı türden tek tek yazılan en çok konu; fazlası listeye bağlanır */
const MAX_EACH = 3
const TABLE = 10
const TONES = ['danger', 'warning', 'info']
const arrives = (t: TransferSummaryDto) => t.type === 'receipt' || t.type === 'return_in' || t.stage === 'transit'
const leaves = (t: TransferSummaryDto) => t.type === 'delivery' || t.type === 'return_out' || (t.type === 'internal' && t.steps === 2 && !t.stage)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [seesTransfers, seesStock, seesCounts, seesRules, seesAdjustments, approves, canValue, canOpen] = await Promise.all(
    ['stock.transfer.read', 'stock.move.read', 'stock.count.read', 'stock.reorder-rule.read', 'stock.adjustment.read', 'stock.adjustment.approve', 'stock.valuation.read', 'stock.transfer.create'].map((p) => ctx.can(p))
  )
  const [open, lots, counts, replenishment, adjustments, summary] = await Promise.all([
    seesTransfers ? ctx.queries.ask(ListTransfers, { openOnly: true }) : [],
    seesStock ? ctx.queries.ask(GetExpiryReport, { withinDays: 30 }) : null,
    seesCounts ? ctx.queries.ask(ListCounts, {}) : [],
    seesRules ? ctx.queries.ask(ListReplenishment, {}) : null,
    seesAdjustments ? ctx.queries.ask(ListAdjustments, { status: 'submitted' }) : [],
    seesStock ? ctx.queries.ask(ListStockSummary, {}) : null,
  ])
  const today = localDate(new Date())
  const nameOf = await partnerNames(ctx, open.map((t) => t.partnerId))
  const show = (id: string) => ctx.url('transfers.show', { id })
  const about = (t: TransferSummaryDto) => [nameOf(t.partnerId) || `${t.stage === 'transit' ? __('Başka depodan') : t.fromLocationPath} → ${t.toLocationPath}`, t.number, t.sourceNo].filter(Boolean).join(' · ')
  const todos: Todo[] = []
  const tiles: Tile[] = []

  /** İlk birkaç emir tek tek, kalanı tek satırda */
  const each = (rows: readonly TransferSummaryDto[], topic: (t: TransferSummaryDto) => Omit<Todo, 'action'> & { text: string }, rest: (count: number) => string, href: string) => {
    const sorted = [...rows].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    for (const t of sorted.slice(0, MAX_EACH)) {
      const { text, ...todo } = topic(t)
      todos.push({ ...todo, action: { text, href: show(t.id) } })
    }
    if (sorted.length > MAX_EACH) todos.push({ tone: topic(sorted[0]!).tone, title: rest(sorted.length - MAX_EACH), detail: __('Hepsini listede görün.'), action: { text: __('Listeye bak'), href } })
  }

  if (seesTransfers) {
    const late = open.filter((t) => t.scheduledDate < today)
    const lateOut = late.filter((t) => leaves(t) && t.status === 'ready')
    const lateIn = late.filter((t) => arrives(t) && t.status !== 'draft')
    const waiting = open.filter((t) => t.status === 'waiting' && leaves(t))
    const shipToday = open.filter((t) => leaves(t) && t.status === 'ready' && t.scheduledDate <= today)
    const incoming = open.filter((t) => arrives(t) && t.status !== 'draft')
    const putaway = open.filter((t) => (t.stage === 'inspect' || t.stage === 'putaway') && t.status === 'ready')
    const work = ctx.url('work.index')
    each(lateOut, (t) => ({ tone: 'danger', title: __('Sevk {days} gün gecikti', { days: daysLate(t.scheduledDate, today) }), detail: about(t), text: __('Emri aç') }), (count) => __('{count} geciken sevk daha var', { count }), `${ctx.url('deliveries.index')}?status=late`)
    each(waiting, (t) => ({ tone: 'warning', title: __('Sevk için mal eksik'), detail: `${about(t)} · ${dmy(t.scheduledDate)}`, text: __('Eksiklere bak') }), (count) => __('{count} sevkin daha malı eksik', { count }), `${ctx.url('deliveries.index')}?status=waiting`)
    each(lateIn, (t) => ({ tone: 'warning', title: t.stage === 'transit' ? __('Yoldaki mal teslim alınmadı') : __('Beklenen mal gelmedi'), detail: `${about(t)} · ${dmy(t.scheduledDate)}`, text: __('Emri aç') }), (count) => __('{count} geciken kabul daha var', { count }), `${ctx.url('receipts.index')}?status=late`)
    if (putaway.length) todos.push({ tone: 'info', title: __('{count} kabulün malı rafa konmadı', { count: putaway.length }), detail: __('Rafa konana kadar satılamaz.'), action: { text: __('Yerleştir'), href: `${work}?tab=putaway` } })
    tiles.push(
      { title: __('Bugün yola çıkacak'), value: String(shipToday.length), icon: 'ti ti-truck-delivery', href: `${work}?tab=ship`, ...(lateOut.length ? { color: 'rose', trendLabel: __('{count} gecikmiş', { count: lateOut.length }) } : {}) },
      { title: __('Gelecek mal'), value: String(incoming.length), icon: 'ti ti-inbox', href: `${work}?tab=receive`, ...(lateIn.length ? { color: 'amber', trendLabel: __('{count} gecikmiş', { count: lateIn.length }) } : {}) },
      { title: __('Malı eksik sevk'), value: String(waiting.length), icon: 'ti ti-alert-triangle', href: `${ctx.url('deliveries.index')}?status=waiting`, ...(waiting.length ? { color: 'amber' } : {}) },
      { title: __('Yoldaki transfer'), value: String(open.filter((t) => t.stage === 'transit').length), icon: 'ti ti-arrows-exchange', href: ctx.url('internal.index') }
    )
  }
  if (approves) for (const a of adjustments.slice(0, MAX_EACH)) todos.push({ tone: 'warning', title: __('Düzeltme fişi onayınızı bekliyor'), detail: `${a.number} · ${__('{count} ürün', { count: a.lineCount })} · ${dmy(a.date)}`, action: { text: __('İncele'), href: ctx.url('adjustments.show', { id: a.id }) } })
  for (const c of counts.filter((x) => x.status === 'review')) todos.push({ tone: 'warning', title: __('Sayım farkı karar bekliyor'), detail: `${c.number} · ${c.locationPath} · ${__('{count} fark', { count: c.differenceCount })}`, action: { text: __('Farklara bak'), href: ctx.url('counts.show', { id: c.id }) } })
  if (lots) {
    const expired = lots.filter((l) => l.daysLeft < 0)
    if (expired.length) todos.push({ tone: 'danger', title: __('{count} lotun son kullanma tarihi geçti', { count: expired.length }), detail: [...new Set(expired.map((l) => `${l.variantCode} ${l.lotCode}`))].slice(0, 4).join(', '), action: (await ctx.can('stock.adjustment.create')) ? { text: __('Fire fişi aç'), href: `${ctx.url('adjustments.new')}?reason=expired` } : { text: __('Lotlara bak'), href: ctx.url('reports.expiry') } })
    tiles.push({ title: __('SKT yaklaşan lot (30 gün)'), value: String(lots.length - expired.length), icon: 'ti ti-calendar-event', href: ctx.url('reports.expiry') })
  }
  if (summary) {
    const negative = summary.filter((s) => s.state === 'negative')
    const out = summary.filter((s) => s.state === 'low' || s.state === 'out' || s.state === 'negative')
    if (negative.length) todos.push({ tone: 'danger', title: __('{count} ürün eksi stokta', { count: negative.length }), detail: negative.slice(0, 4).map((s) => s.variantCode).join(', '), action: { text: __('Ürünlere bak'), href: `${ctx.url('products.index')}?state=out` } })
    tiles.push({ title: __('Azalan ya da biten ürün'), value: String(out.length), icon: 'ti ti-packages', href: `${ctx.url('products.index')}?state=low` })
  }
  if (replenishment) {
    const needed = replenishment.filter((r) => Number(r.suggested) > 0).length
    if (needed) todos.push({ tone: 'info', title: __('{count} ürün sipariş noktasının altında', { count: needed }), detail: __('Öneriyi gözden geçirip satın almaya ya da üretime gönderin.'), action: { text: __('Önerilere bak'), href: ctx.url('replenishment.index') } })
  }
  if (seesCounts) tiles.push({ title: __('Süren sayım'), value: String(counts.filter((c) => c.status === 'in_progress' || c.status === 'review').length), icon: 'ti ti-clipboard-check', href: `${ctx.url('counts.index')}?open=1` })
  // Modül Oluşturucu ile eklenen kayıt türlerinin bağlantıları; modülün kendi sayfaları menüdedir.
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  todos.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone))
  const upcoming = (rows: readonly TransferSummaryDto[]) =>
    [...rows].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)).slice(0, TABLE).map((t) => ({ number: t.number, href: show(t.id), partner: nameOf(t.partnerId) || (t.stage === 'transit' ? __('Başka depodan') : t.type === 'internal' ? t.toLocationPath : ''), typeLabel: TYPE_LABEL[t.type], day: dmy(t.scheduledDate), late: t.scheduledDate < today, lineCount: t.lineCount, waiting: t.status === 'waiting' }))
  return respond.view('stock::workspace', {
    charts: canValue ? [{ title: __('Stok değeri, ürün bazında'), type: 'treemap', table: { src: ctx.url('reports.inventory'), label: __('Ürün'), values: [__('Değer')] } }, { title: __('Stok değeri, depo bazında'), type: 'donut', table: { src: ctx.url('reports.inventory'), label: __('Depo'), values: [__('Değer')] } }, { title: __('Ürün bazında tüketim'), type: 'pareto', table: { src: ctx.url('reports.abc'), nth: 1, label: __('Ürün'), values: [__('Tüketim değeri')] } }] : [],
    tiles,
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    outgoing: upcoming(open.filter((t) => leaves(t) && t.status !== 'draft')),
    incoming: upcoming(open.filter((t) => arrives(t) && t.status !== 'draft')),
    seesTransfers,
    others: links.length ? [{ title: __('Kayıtlar'), links }] : [],
    links: { work: ctx.url('work.index'), ship: `${ctx.url('work.index')}?tab=ship`, receive: `${ctx.url('work.index')}?tab=receive`, newReceipt: canOpen ? ctx.url('receipts.new') : '', newDelivery: canOpen ? ctx.url('deliveries.new') : '' },
  })
}
