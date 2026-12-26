/** Genel muhasebe · Çalışma alanı: taslak ve dengesiz fişler, dönem durumu. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { GetTrialBalance, ListFiscalYears, ListJournalEntries, ListPostingEvents, ListVatOffsets } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
import { PERIOD_STATUS, VAT_OFFSET_STATUS } from '../labels.ts'
// atlas:imports


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canEntries, canAccounts, canSetup, canMapping, canReport, canVat, years] = await Promise.all([
    ctx.can('accounting.entry.read'),
    ctx.can('accounting.account.read'),
    ctx.can('accounting.settings.manage'),
    ctx.can('accounting.mapping.manage'),
    ctx.can('accounting.report.read'),
    ctx.can('accounting.vat.manage'),
    ctx.queries.ask(ListFiscalYears, {}),
  ])
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const links: Array<{ label: string; href: string }> = []
  const today = localDate(new Date())
  const periods = years.flatMap((y) => y.periods)
  if (years.length) {
    const current = periods.find((p) => p.startDate <= today && today <= p.endDate)
    tiles.push({
      title: current ? `${current.name} dönemi` : 'Bugünkü dönem',
      value: current ? PERIOD_STATUS[current.status]!.text : 'Mali yıl açılmamış',
      icon: 'ti ti-calendar',
      href: ctx.url('periods.index'),
      alert: !current,
    })
    tiles.push({
      title: 'Kilitlenmemiş geçmiş dönem',
      value: String(periods.filter((p) => p.endDate < today && p.status !== 'locked').length),
      icon: 'ti ti-lock-open',
      href: ctx.url('periods.index'),
    })
  }
  if (canEntries) {
    // Mali yıl açılmadan gelen olaylar da burada birikir; yıl açılınca yeniden işlenir.
    const failedEvents = await ctx.queries.ask(ListPostingEvents, { status: 'failed' })
    const failed = failedEvents.length
    const drafts = years.length ? await ctx.queries.ask(ListJournalEntries, { status: 'draft' }) : []
    if (years.length || failed)
      tiles.push({
        title: 'Eşlenemeyen olay',
        value: String(failed),
        icon: 'ti ti-alert-triangle',
        href: '#failed',
        alert: failed > 0,
      })
    if (years.length) {
      const unbalanced = drafts.filter((e) => !e.isBalanced).length
      const href = '#drafts'
      tiles.push({ title: 'Taslak fiş', value: String(drafts.length), icon: 'ti ti-notes', href })
      tiles.push({
        title: 'Dengesiz taslak',
        value: String(unbalanced),
        icon: 'ti ti-sum',
        href,
        alert: unbalanced > 0,
      })
    }
    if (years.length || failed) {
      lists.push(
        workspaceList(
          'drafts',
          'Taslak fişler',
          ['Fiş', 'Tarih', 'Açıklama', '#Borç', '#Alacak', 'Denge'],
          drafts,
          (e) => ({
            href: ctx.url('entries.show', { id: e.id }),
            cells: [e.number, dmy(e.date), e.description, trMoney(e.totalDebit), trMoney(e.totalCredit), e.isBalanced ? 'Dengeli' : { text: 'Dengesiz', badge: 'danger' }],
          }),
          { more: `${ctx.url('entries.index')}?status=draft`, empty: 'Taslak fiş yok.' }
        ),
        workspaceList(
          'failed',
          'Eşlenemeyen olaylar',
          ['Belge', 'Tarih', 'Hata'],
          failedEvents,
          (e) => ({ href: ctx.url('postings.show', { id: e.id }), cells: [e.source.no || e.eventType, dmy(e.date), e.error] }),
          { more: ctx.url('postings.index'), empty: 'Muhasebeye aktarılamayan belge yok.' }
        )
      )
    }
    links.push({ label: 'Yevmiye fişleri', href: ctx.url('entries.index') })
    links.push({ label: 'Dağıtım şablonları', href: ctx.url('recurring.index') })
    links.push({ label: 'Ters kayıtlar', href: ctx.url('reversals.index') })
    links.push({ label: 'Eşlenemeyen olaylar', href: ctx.url('postings.index') })
  }
  if (canVat) {
    const last = periods.filter((p) => p.endDate < today).sort((a, b) => (a.endDate < b.endDate ? 1 : -1))[0]
    const vat = last
      ? (await ctx.queries.ask(ListVatOffsets, { year: Number(last.endDate.slice(0, 4)) })).find((v) => v.periodId === last.id)
      : undefined
    if (vat)
      tiles.push({
        title: `${vat.periodName} KDV mahsubu`,
        value: vat.isStale ? 'Yenilenmeli' : VAT_OFFSET_STATUS[vat.status]!.text,
        icon: 'ti ti-receipt-tax',
        href: ctx.url('vat-offsets.show', { id: vat.periodId }),
        alert: vat.isStale || vat.status === 'pending',
      })
    links.push({ label: 'KDV mahsubu', href: ctx.url('vat-offsets.index') })
    links.push({ label: 'KDV hazırlık', href: ctx.url('vat-returns.index') })
  }
  if (canReport) {
    if (years.length) {
      const trial = await ctx.queries.ask(GetTrialBalance, {})
      tiles.push({
        title: 'Mizan toplamı (yıl başından)',
        value: trial.isBalanced ? trMoney(trial.totals.totalDebit) : 'Dengesiz',
        icon: 'ti ti-scale',
        href: ctx.url('reports.trial'),
        alert: !trial.isBalanced,
      })
    }
    links.push({ label: 'Mizan', href: ctx.url('reports.trial') })
    links.push({ label: 'Bilanço', href: ctx.url('reports.balance-sheet') })
    links.push({ label: 'Gelir tablosu', href: ctx.url('reports.income-statement') })
    links.push({ label: 'Masraf merkezi raporu', href: ctx.url('reports.cost-centers') })
    links.push({ label: 'Yevmiye defteri', href: ctx.url('reports.journal') })
    links.push({ label: 'Büyük defter', href: ctx.url('reports.ledger') })
    links.push({ label: 'Hesap ekstresi', href: ctx.url('reports.statement') })
  }
  links.push({ label: 'Mali yıllar ve dönemler', href: ctx.url('periods.index') })
  if (await ctx.can('accounting.year.close')) links.push({ label: 'Yıl sonu kapanışı', href: ctx.url('year-end.index') })
  if (canAccounts) links.push({ label: 'Hesap planı', href: ctx.url('accounts.index') })
  if (canAccounts) links.push({ label: 'Masraf merkezleri', href: ctx.url('cost-centers.index') })
  if (canMapping) links.push({ label: 'Hesap belirleme kuralları', href: ctx.url('mapping.index') })
  // atlas:tiles
  return respond.view('accounting::workspace', {
    start: years.length ? null : { canSetup, href: ctx.url('periods.index') },
    workspace: {
      title: 'Genel muhasebe',
      groups: [{ caption: 'Kayıt', items: years.length && (await ctx.can('accounting.entry.create')) ? [{ text: 'Yeni fiş', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('entries.new') }] : [] }],
      tiles,
      lists,
      charts: (await ctx.can('accounting.report.read')) ? [{ title: 'Hesap bakiyeleri', type: 'bar', class: 'ax-chart--wide', table: { src: ctx.url('reports.trial'), label: 'Hesap', values: ['Borç bakiyesi', 'Alacak bakiyesi'] } }] : [],
      links: [{ title: 'Kayıtlar', links }],
      empty: null,
    },
  })
}
