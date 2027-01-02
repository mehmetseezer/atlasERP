/** Genel muhasebe · Çalışma alanı: muhasebecinin gün başında baktığı sayfa; fişi oluşmayan işlem, yaklaşan beyanname, kapanacak ay (ADR-0082). */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPeriodClose, GetTaxCalendar, GetTrialBalance, ListFiscalYears, ListJournalEntries, ListPostingEvents } from '../../../contracts/index.ts'
import { trMoney } from '../form-errors.ts'
import { PERIOD_STATUS } from '../labels.ts'
import { byTone, closeTodos, dueText, taxName, taxTodo, type Todo } from '../signals.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
  trendLabel?: string
}
const MAX_TODOS = 10
/** Listeyi tek konu doldurmasın */
const MAX_TAX = 4
/** Bundan uzak beyanname yalnızca kutuda sayılır, yapılacak iş olarak yazılmaz */
const TAX_DAYS = 21

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const can = async (p: string) => ctx.can(`accounting.${p}`)
  const [canEntries, canCreate, canSetup, canReport, canVat, years] = await Promise.all([
    can('entry.read'), can('entry.create'), can('settings.manage'), can('report.read'), can('vat.manage'), ctx.queries.ask(ListFiscalYears, {}),
  ])
  const today = localDate(new Date())
  const started = years.length > 0
  const periods = years.flatMap((y) => y.periods).sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
  // Kapanış sırayla yapılır: işe en eski kilitlenmemiş aydan başlanır.
  // Şirketin kullanmaya başlamadan önceki boş ayları iş sayılmaz; ilk kilitte birlikte kilitlenir.
  const first = periods.findIndex((p) => p.entryCount)
  const open = first < 0 ? [] : periods.slice(first).filter((p) => p.endDate < today && p.status !== 'locked')
  const [events, drafts, tax, close, trial] = await Promise.all([
    canEntries ? ctx.queries.ask(ListPostingEvents, { status: 'failed' }) : null,
    canEntries && started ? ctx.queries.ask(ListJournalEntries, { status: 'draft' }) : null,
    canVat && started ? ctx.queries.ask(GetTaxCalendar, {}) : null,
    canReport && open[0] ? ctx.queries.ask(GetPeriodClose, { id: open[0].id }) : null,
    canReport && started ? ctx.queries.ask(GetTrialBalance, {}) : null,
  ])
  const tiles: Tile[] = []
  const todos: Todo[] = []

  if (started) {
    const current = periods.find((p) => p.startDate <= today && today <= p.endDate)
    if (!current)
      todos.push({ tone: 'danger', title: __('{year} mali yılı açılmamış', { year: today.slice(0, 4) }), detail: __('Bugünün işlemlerinin fişi oluşmaz; yıl açılınca bekleyenler yeniden işlenir.'), action: canSetup ? { text: __('Mali yıl aç'), href: ctx.url('periods.index'), primary: true } : null })
    tiles.push({ title: current ? __('{name} dönemi', { name: current.name }) : __('Bugünkü dönem'), value: current ? PERIOD_STATUS[current.status]!.text : __('Açılmamış'), icon: 'ti ti-calendar', href: ctx.url('periods.index') })
  }
  if (events && (started || events.length)) {
    const href = ctx.url('postings.index')
    tiles.push({ title: __('Fişi oluşmayan işlem'), value: String(events.length), icon: 'ti ti-alert-triangle', href, ...(events.length ? { color: 'rose' } : {}) })
    if (events.length)
      todos.push({ tone: 'danger', title: __('{count} işlemin fişi oluşmadı', { count: events.length }), detail: [...new Set(events.map((e) => e.error))].slice(0, 2).join(' · '), action: { text: __('İşlemlere bak'), href } })
  }
  if (tax) {
    const late = tax.rows.filter((r) => r.state === 'late').length
    const next = tax.rows.find((r) => r.state === 'due')
    const href = ctx.url('tax-calendar.index')
    if (tax.started) tiles.push({ title: __('Verilecek beyanname'), value: String(tax.rows.length), icon: 'ti ti-calendar-due', href, ...(late ? { color: 'rose', trendLabel: __('{count} gecikti', { count: late }) } : next ? { trendLabel: `${taxName(next)}: ${dueText(next)}` } : {}) })
    else if (canSetup) todos.push({ tone: 'info', title: __('Vergi takvimini başlatın'), detail: __('Mükellefiyeti seçince beyanname günleri burada hatırlatılır.'), action: { text: __('Takvimi başlat'), href: `${ctx.url('settings.show')}#tax` } })
    const until = localDate(new Date(Date.now() + TAX_DAYS * 86_400_000))
    const soon = tax.rows.filter((r) => r.dueDate <= until)
    for (const r of soon.slice(0, MAX_TAX)) todos.push(taxTodo(ctx, r))
    if (soon.length > MAX_TAX) todos.push({ tone: 'info', title: __('{count} beyanname daha bekliyor', { count: soon.length - MAX_TAX }), detail: __('Son günü yakın olan önce sıralanır.'), action: { text: __('Vergi takvimi'), href } })
  }
  if (started) tiles.push({ title: __('Kilitlenmemiş geçmiş ay'), value: String(open.length), icon: 'ti ti-lock-open', href: open[0] && canReport ? ctx.url('periods.show', { id: open[0].id }) : ctx.url('periods.index'), ...(open.length > 1 ? { color: 'amber' } : {}) })
  if (close) {
    const waiting = closeTodos(ctx, close)
    const required = close.steps.filter((s) => s.state === 'todo').length
    todos.push({
      tone: open.length > 1 ? 'warning' : 'info',
      title: required ? __('{name} kapanışı: {count} iş kaldı', { name: close.name, count: required }) : __('{name} kilitlenebilir', { name: close.name }),
      detail: waiting.length ? `${required ? '' : `${__('Bakmanız önerilir')}: `}${waiting.slice(0, 3).map((t) => t.title).join(' · ')}` : __('Kilitlemeden önce yapılacak iş kalmadı.'),
      action: { text: __('Kapanışı aç'), href: ctx.url('periods.show', { id: close.id }) },
    })
  }
  if (drafts?.length) {
    const unbalanced = drafts.filter((e) => !e.isBalanced).length
    const waiting = drafts.filter((e) => e.approvalRequestId).length
    todos.push({
      tone: unbalanced ? 'warning' : 'info',
      title: __('{count} fiş taslakta', { count: drafts.length }),
      detail: [unbalanced ? __('{count} tanesinin borcu ve alacağı eşit değil', { count: unbalanced }) : '', waiting ? __('{count} tanesi onay bekliyor', { count: waiting }) : '', __('Kesinleşene kadar defterde görünmez')].filter(Boolean).join(' · '),
      action: { text: __('Taslaklara bak'), href: `${ctx.url('entries.index')}?status=draft` },
    })
  }
  if (trial) {
    tiles.push({ title: __('Mizan toplamı (yıl başından)'), value: trial.isBalanced ? trMoney(trial.totals.totalDebit) : __('Dengesiz'), icon: 'ti ti-scale', href: ctx.url('reports.trial'), ...(trial.isBalanced ? {} : { color: 'rose' }) })
  }
  todos.sort(byTone)

  const link = (label: string, route: string) => ({ label, href: ctx.url(route) })
  /** Üretilen modül sayfalarının bağlantıları buraya eklenir */
  const links: Array<{ label: string; href: string }> = []
  const groups = [
    ...(canEntries ? [{ title: __('Fişler'), links: [link(__('Yevmiye fişleri'), 'entries.index'), link(__('Dağıtım şablonları'), 'recurring.index'), link(__('Ters kayıtlar'), 'reversals.index')] }] : []),
    ...(canReport ? [{ title: __('Defter ve tablolar'), links: [link(__('Mizan'), 'reports.trial'), link(__('Hesap ekstresi'), 'reports.statement'), link(__('Defter mutabakatı'), 'reports.reconciliation'), link(__('Bilanço'), 'reports.balance-sheet'), link(__('Gelir tablosu'), 'reports.income-statement'), link(__('Masraf merkezi raporu'), 'reports.cost-centers')] }] : []),
    ...(canVat ? [{ title: __('Vergi'), links: [link(__('Vergi takvimi'), 'tax-calendar.index'), link(__('KDV hazırlık'), 'vat-returns.index'), link(__('KDV mahsubu'), 'vat-offsets.index')] }] : []),
    { title: __('Dönem'), links: [link(__('Mali yıllar ve dönemler'), 'periods.index'), ...((await can('year.close')) ? [link(__('Yıl sonu kapanışı'), 'year-end.index')] : []), ...(canCreate ? [link(__('Açılış bakiyeleri'), 'opening.new')] : [])] },
  ]
  // atlas:tiles
  return respond.view('accounting::workspace', {
    charts: canReport && started ? [{ title: __('Hesap bakiyeleri'), type: 'bar', class: 'ax-chart--wide', table: { src: ctx.url('reports.trial'), label: __('Hesap'), values: [__('Borç bakiyesi'), __('Alacak bakiyesi')] } }] : [],
    started,
    tiles,
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    canSetup,
    actions: { setup: ctx.url('periods.index'), entry: canCreate && started ? ctx.url('entries.new') : '', close: close ? ctx.url('periods.show', { id: close.id }) : '' },
    groups: links.length ? [...groups, { title: __('Kayıtlar'), links }] : groups,
  })
}
