/** Finans · Çalışma alanı: finansçının gün başında baktığı sayfa; eldeki para, aranacak müşteri, ödenecek borç ve yarım kalan belge (ADR-0081). */
import { __ } from '@atlas/kernel'
import { respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CountOpenBankLines,
  GetInstrumentMaturity,
  GetPayables,
  ListCollections,
  ListInvoices,
  ListPayments,
  ListUninvoicedDispatches,
  ListVendorBills,
} from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
import { byTone, collectionTodo, daysUntil, type Todo } from '../signals.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href?: string
  color?: string
  trendLabel?: string
}
const MAX_TODOS = 10
/** Listeyi tek konu doldurmasın: en acil müşteriler tek tek, kalanı tahsilat takibinde */
const MAX_CALLS = 4
/** Düzenli ödeme bu kadar gün kala tek başına konu olur */
const NEAR_DAYS = 3

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canInvoices, canBills, canLedger, canPayments, canCash, canInstruments, canMatch, canNote, canReceive, canPay, canInvoice] = await Promise.all(
    (['invoice.read', 'vendor-bill.read', 'ledger.read', 'payment.read', 'cash.read', 'instrument.read', 'bank.reconcile', 'collection.manage', 'payment.create', 'payment.create', 'invoice.create'] as const).map((p) => ctx.can(`finance.${p}`))
  )
  const [late, payables, invoices, dispatches, bills, receipts, payments, maturity, bankLines] = await Promise.all([
    canLedger ? ctx.queries.ask(ListCollections, {}) : null,
    canPayments ? ctx.queries.ask(GetPayables, { days: 14 }) : null,
    canInvoices ? ctx.queries.ask(ListInvoices, { type: 'sale' }) : null,
    canInvoices ? ctx.queries.ask(ListUninvoicedDispatches, {}) : null,
    canBills ? ctx.queries.ask(ListVendorBills, { excludeReturns: true }) : null,
    canPayments ? ctx.queries.ask(ListPayments, { direction: 'in' }) : null,
    canPayments ? ctx.queries.ask(ListPayments, { direction: 'out' }) : null,
    canInstruments ? ctx.queries.ask(GetInstrumentMaturity, {}) : null,
    canMatch ? ctx.queries.ask(CountOpenBankLines, {}) : null,
  ])
  const tiles: Tile[] = []
  const todos: Todo[] = []
  const collections = ctx.url('collections.index')
  const payablesUrl = ctx.url('payables.index')

  if (payables) {
    const { overdue, week } = payables.totals
    if (payables.available !== null) tiles.push({ title: __('Kasa ve bankadaki para (TRY)'), value: trMoney(payables.available), icon: 'ti ti-wallet', href: payablesUrl })
    tiles.push({ title: __('Bu hafta ödenecek (TRY)'), value: trMoney(sumDecimals([overdue, week])), icon: 'ti ti-calendar-due', href: payablesUrl, ...(Number(overdue) > 0 ? { color: 'amber', trendLabel: __('{amount} gecikmiş', { amount: trMoney(overdue) }) } : {}) })
    const open = payables.rows.filter((r) => !r.holdReason)
    const overdueRows = open.filter((r) => r.bucket === 'overdue')
    if (overdueRows.length)
      todos.push({ tone: 'danger', title: __('{count} ödeme gecikti', { count: overdueRows.length }), detail: [[...new Set(overdueRows.map((r) => r.title))].slice(0, 3).join(', '), __('{amount} TL', { amount: trMoney(overdue) })].join(' · '), action: { text: __('Ödeneceklere bak'), href: payablesUrl } })
    if (payables.shortOn)
      todos.push({ tone: 'danger', title: payables.shortOn <= payables.today ? __('Eldeki para gecikmiş ödemelere yetmiyor') : __('Para {date} günü yetmiyor', { date: dmy(payables.shortOn) }), detail: __('Gelecek tahsilatlar hesaba katılmadı; önce kimi ödeyeceğinize vade sırasından karar verin.'), action: { text: __('Ödeneceklere bak'), href: payablesUrl } })
    for (const r of open.filter((x) => x.kind === 'planned' && daysUntil(x.dueDate) >= 0 && daysUntil(x.dueDate) <= NEAR_DAYS).slice(0, 3))
      todos.push({ tone: 'warning', title: daysUntil(r.dueDate) ? __('{name}: {days} gün kaldı', { name: r.title, days: daysUntil(r.dueDate) }) : __('{name}: ödeme günü bugün', { name: r.title }), detail: __('{amount} TL', { amount: trMoney(r.amount) }), action: { text: __('Aç'), href: ctx.url('planned-payments.show', { id: r.id }) } })
  }

  if (late) {
    const calls = late.filter((r) => r.needsCall)
    tiles.push({ title: __('Vadesi geçen alacak (TRY)'), value: trMoney(sumDecimals(late.map((r) => r.overdue))), icon: 'ti ti-alert-triangle', href: `${collections}?show=all`, ...(calls.length ? { color: 'rose', trendLabel: __('{count} müşteri aranacak', { count: calls.length }) } : {}) })
    for (const r of calls.slice(0, MAX_CALLS)) {
      const todo = collectionTodo(r, ctx.url('partners.show', { id: r.partnerId }), !!canNote)
      todos.push({ ...todo, title: `${r.partnerName}: ${todo.title}`, action: todo.action ?? { text: __('Cariyi aç'), href: ctx.url('partners.show', { id: r.partnerId }) } })
    }
    if (calls.length > MAX_CALLS) todos.push({ tone: 'warning', title: __('{count} müşteri daha aranacak', { count: calls.length - MAX_CALLS }), detail: __('Tutarı büyük olan önce sıralanır.'), action: { text: __('Tahsilat takibi'), href: collections } })
  }

  if (invoices) {
    const href = ctx.url('invoices.index')
    const count = (status: string) => invoices.filter((d) => d.status === status).length
    const [draft, waiting] = [count('draft'), count('pending_approval')]
    if (draft) todos.push({ tone: 'info', title: __('{count} satış faturası taslakta', { count: draft }), detail: __('Kesinleşene kadar müşteri borçlanmaz, KDV dökümüne girmez.'), action: { text: __('Taslaklara bak'), href: `${href}?status=draft` } })
    if (waiting) todos.push({ tone: 'info', title: __('{count} satış faturası onay bekliyor', { count: waiting }), detail: __('Onaylanınca kendiliğinden kesinleşir.'), action: { text: __('Onaydakilere bak'), href: `${href}?status=pending_approval` } })
  }
  if (dispatches?.available && dispatches.dueDays > 0) {
    const href = ctx.url('reports.dispatches')
    tiles.push({ title: __('{dueDays} günü geçen faturasız sevk', { dueDays: dispatches.dueDays }), value: String(dispatches.overdueCount), icon: 'ti ti-truck-delivery', href, ...(dispatches.overdueCount ? { color: 'amber' } : {}) })
    if (dispatches.overdueCount) todos.push({ tone: 'warning', title: __('{count} sevkin faturası gecikti', { count: dispatches.overdueCount }), detail: __('Mal gitti, faturası kesilmedi; yasal süre kaçmadan kesin.'), action: { text: __('Sevklere bak'), href } })
  }
  if (bills) {
    const draft = bills.filter((d) => d.status === 'draft').length
    if (draft) todos.push({ tone: 'info', title: __('{count} alış faturası taslakta', { count: draft }), detail: __('Kesinleşene kadar ödeneceklere girmez.'), action: { text: __('Taslaklara bak'), href: `${ctx.url('bills.index')}?status=draft` } })
    const held = bills.filter((d) => d.holdReason).length
    if (held) todos.push({ tone: 'info', title: __('{count} faturanın ödemesi durduruldu', { count: held }), detail: __('Tedarikçiyle sonuca bağlanınca ödemeye açılır.'), action: { text: __('Ödeneceklere bak'), href: payablesUrl } })
  }
  for (const [docs, route, texts] of [
    [receipts, 'receipts', { draft: (n: number) => __('{count} tahsilat taslakta', { count: n }), open: (n: number) => __('{count} tahsilat faturaya bağlanmadı', { count: n }) }],
    [payments, 'payments', { draft: (n: number) => __('{count} ödeme taslakta', { count: n }), open: (n: number) => __('{count} ödeme faturaya bağlanmadı', { count: n }) }],
  ] as const) {
    const href = ctx.url(`${route}.index`)
    const draft = docs?.filter((d) => d.status === 'draft').length ?? 0
    const open = docs?.filter((d) => Number(d.residual) > 0).length ?? 0
    if (draft) todos.push({ tone: 'info', title: texts.draft(draft), detail: __('Kesinleşene kadar cari hesaba ve kasaya yazılmaz.'), action: { text: __('Taslaklara bak'), href: `${href}?status=draft` } })
    if (open) todos.push({ tone: 'info', title: texts.open(open), detail: __('Bağlanmayan para avans olarak durur; açık fatura gecikmiş görünür.'), action: { text: __('Bağlanmayanlara bak'), href: `${href}?open=1` } })
  }
  if (maturity) {
    const href = ctx.url('instruments.index')
    const bounced = maturity.states.find((s) => s.direction === 'received' && s.state === 'bounced')
    const due = maturity.buckets.filter((b) => b.key === 'overdue' || b.key === 'd7').map((b) => b.receivable)
    const count = due.reduce((n, b) => n + b.count, 0)
    if (bounced?.count) todos.push({ tone: 'danger', title: __('{count} çek ya da senet karşılıksız', { count: bounced.count }), detail: __('Müşteriye iade edin ya da yerine ödeme alın; borcu cari hesapta yeniden açıldı.'), action: { text: __('Karşılıksızlara bak'), href: `${href}?state=bounced` } })
    if (count) todos.push({ tone: 'info', title: __('{count} çek ya da senedin vadesi bu hafta', { count }), detail: __('Bankaya tahsile verin ya da tahsil edildiğini yazın.'), action: { text: __('Vadelere bak'), href: ctx.url('reports.instruments') } })
  }
  if (bankLines !== null) {
    const href = ctx.url('bank-statements.index')
    tiles.push({ title: __('Eşleşmeyen banka satırı'), value: String(bankLines), icon: 'ti ti-file-import', href })
    if (bankLines) todos.push({ tone: 'info', title: __('{count} banka satırı eşleşmeyi bekliyor', { count: bankLines }), detail: __('Gelen ve giden para eşleşince tahsilat ve ödemeler kendiliğinden yazılır.'), action: { text: __('Ekstrelere bak'), href } })
  }
  // Modül Oluşturucu ile eklenen kayıt türlerinin bağlantıları; modülün kendi sayfaları menüdedir.
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  todos.sort(byTone)
  return respond.view('finance::workspace', {
    charts: [
      ...(canLedger ? [{ title: __('Alacak yaşlandırma'), type: 'treemap', table: { src: ctx.url('aging.index'), label: __('Cari') } }, { title: __('Borç yaşlandırma'), type: 'treemap', table: { src: `${ctx.url('aging.index')}?side=payable`, label: __('Cari') } }] : []),
      ...(canCash ? [{ title: __('Kasa giriş ve çıkışı'), type: 'column', table: { src: ctx.url('reports.cash'), label: __('Gün'), values: [__('Giriş'), __('Çıkış')] } }] : []),
      ...(canInstruments ? [{ title: __('Çek ve senet vadeleri'), type: 'column', table: { src: ctx.url('reports.instruments'), label: __('Vade'), values: [__('Tahsil edilecek'), __('Ödenecek')] } }] : []),
    ],
    tiles,
    any: [canInvoices, canBills, canLedger, canPayments, canCash, canInstruments].some(Boolean),
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    promises: (late ?? [])
      .filter((r) => r.state === 'promised')
      .sort((a, b) => a.last!.promiseDate.localeCompare(b.last!.promiseDate))
      .slice(0, 6)
      .map((r) => ({ date: dmy(r.last!.promiseDate), name: r.partnerName, amount: trMoney(r.last!.promiseAmount), href: ctx.url('partners.show', { id: r.partnerId }) })),
    upcoming: (payables?.rows ?? [])
      .filter((r) => !r.holdReason && r.bucket !== 'overdue')
      .slice(0, 6)
      .map((r) => ({ date: dmy(r.dueDate), name: r.title, docNo: r.docNo, amount: trMoney(r.amountLocal), remaining: r.remaining === null ? '' : trMoney(r.remaining), low: !!r.remaining?.startsWith('-') })),
    showRemaining: !!payables && payables.available !== null,
    others: links.length ? [{ title: __('Kayıtlar'), links }] : [],
    links: {
      receipt: canReceive ? ctx.url('receipts.new') : '',
      payment: canPay ? ctx.url('payments.new') : '',
      invoice: canInvoice ? ctx.url('invoices.new') : '',
      collections,
      payables: payablesUrl,
    },
  })
}
