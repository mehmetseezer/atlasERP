/** Genel muhasebe · Çalışma alanı: taslak ve dengesiz fişler, dönem durumu. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetTrialBalance, ListFiscalYears, ListJournalEntries, ListPostingEvents, ListVatOffsets } from '../../../contracts/index.ts'
import { trMoney } from '../form-errors.ts'
import { PERIOD_STATUS, VAT_OFFSET_STATUS } from '../labels.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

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
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  const today = localDate(new Date())
  const periods = years.flatMap((y) => y.periods)
  if (years.length) {
    const current = periods.find((p) => p.startDate <= today && today <= p.endDate)
    tiles.push({
      title: current ? __('{name} dönemi', { name: current.name }) : __('Bugünkü dönem'),
      value: current ? PERIOD_STATUS[current.status]!.text : __('Mali yıl açılmamış'),
      icon: 'ti ti-calendar',
      href: ctx.url('periods.index'),
      alert: !current,
    })
    tiles.push({
      title: __('Kilitlenmemiş geçmiş dönem'),
      value: String(periods.filter((p) => p.endDate < today && p.status !== 'locked').length),
      icon: 'ti ti-lock-open',
      href: ctx.url('periods.index'),
    })
  }
  if (canEntries) {
    // Mali yıl açılmadan gelen olaylar da burada birikir; yıl açılınca yeniden işlenir.
    const failed = (await ctx.queries.ask(ListPostingEvents, { status: 'failed' })).length
    if (years.length || failed)
      tiles.push({
        title: __('Eşlenemeyen olay'),
        value: String(failed),
        icon: 'ti ti-alert-triangle',
        href: ctx.url('postings.index'),
        alert: failed > 0,
      })
    if (years.length) {
      const drafts = await ctx.queries.ask(ListJournalEntries, { status: 'draft' })
      const unbalanced = drafts.filter((e) => !e.isBalanced).length
      const href = `${ctx.url('entries.index')}?status=draft`
      tiles.push({ title: __('Taslak fiş'), value: String(drafts.length), icon: 'ti ti-notes', href })
      tiles.push({
        title: __('Dengesiz taslak'),
        value: String(unbalanced),
        icon: 'ti ti-sum',
        href,
        alert: unbalanced > 0,
      })
    }
    links.push({ label: __('Yevmiye fişleri'), href: ctx.url('entries.index') })
    links.push({ label: __('Dağıtım şablonları'), href: ctx.url('recurring.index') })
    links.push({ label: __('Ters kayıtlar'), href: ctx.url('reversals.index') })
    links.push({ label: __('Eşlenemeyen olaylar'), href: ctx.url('postings.index') })
  }
  if (canVat) {
    const last = periods.filter((p) => p.endDate < today).sort((a, b) => (a.endDate < b.endDate ? 1 : -1))[0]
    const vat = last
      ? (await ctx.queries.ask(ListVatOffsets, { year: Number(last.endDate.slice(0, 4)) })).find((v) => v.periodId === last.id)
      : undefined
    if (vat)
      tiles.push({
        title: __('{periodName} KDV mahsubu', { periodName: vat.periodName }),
        value: vat.isStale ? 'Yenilenmeli' : VAT_OFFSET_STATUS[vat.status]!.text,
        icon: 'ti ti-receipt-tax',
        href: ctx.url('vat-offsets.show', { id: vat.periodId }),
        alert: vat.isStale || vat.status === 'pending',
      })
    links.push({ label: __('KDV mahsubu'), href: ctx.url('vat-offsets.index') })
    links.push({ label: __('KDV hazırlık'), href: ctx.url('vat-returns.index') })
  }
  if (canReport) {
    if (years.length) {
      const trial = await ctx.queries.ask(GetTrialBalance, {})
      tiles.push({
        title: __('Mizan toplamı (yıl başından)'),
        value: trial.isBalanced ? trMoney(trial.totals.totalDebit) : 'Dengesiz',
        icon: 'ti ti-scale',
        href: ctx.url('reports.trial'),
        alert: !trial.isBalanced,
      })
    }
    links.push({ label: __('Mizan'), href: ctx.url('reports.trial') })
    links.push({ label: __('Bilanço'), href: ctx.url('reports.balance-sheet') })
    links.push({ label: __('Gelir tablosu'), href: ctx.url('reports.income-statement') })
    links.push({ label: __('Masraf merkezi raporu'), href: ctx.url('reports.cost-centers') })
    links.push({ label: __('Yevmiye defteri'), href: ctx.url('reports.journal') })
    links.push({ label: __('Büyük defter'), href: ctx.url('reports.ledger') })
    links.push({ label: __('Hesap ekstresi'), href: ctx.url('reports.statement') })
  }
  links.push({ label: __('Mali yıllar ve dönemler'), href: ctx.url('periods.index') })
  if (await ctx.can('accounting.year.close')) links.push({ label: __('Yıl sonu kapanışı'), href: ctx.url('year-end.index') })
  if (canAccounts) links.push({ label: __('Hesap planı'), href: ctx.url('accounts.index') })
  if (canAccounts) links.push({ label: __('Masraf merkezleri'), href: ctx.url('cost-centers.index') })
  if (canMapping) links.push({ label: __('Hesap belirleme kuralları'), href: ctx.url('mapping.index') })
  // atlas:tiles
  return respond.view('accounting::workspace', {
    charts: (await ctx.can('accounting.report.read')) ? [{ title: __('Hesap bakiyeleri'), type: 'bar', class: 'ax-chart--wide', table: { src: ctx.url('reports.trial'), label: __('Hesap'), values: [__('Borç bakiyesi'), __('Alacak bakiyesi')] } }] : [],
    started: years.length > 0,
    tiles,
    canSetup,
    setupUrl: ctx.url('periods.index'),
    sideLinks: [{ title: __('Kayıtlar'), links }],
  })
}
