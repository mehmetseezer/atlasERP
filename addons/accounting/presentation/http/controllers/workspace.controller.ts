/** Genel muhasebe · Çalışma alanı: taslak ve dengesiz fişler, dönem durumu. */
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListFiscalYears, ListJournalEntries } from '../../../contracts/index.ts'
import { PERIOD_STATUS } from '../labels.ts'

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canEntries, canAccounts, canSetup, years] = await Promise.all([
    ctx.can('accounting.entry.read'),
    ctx.can('accounting.account.read'),
    ctx.can('accounting.settings.manage'),
    ctx.queries.ask(ListFiscalYears, {}),
  ])
  const tiles: Tile[] = []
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
    if (years.length) {
      const drafts = await ctx.queries.ask(ListJournalEntries, { status: 'draft' })
      const unbalanced = drafts.filter((e) => !e.isBalanced).length
      const href = `${ctx.url('entries.index')}?status=draft`
      tiles.push({ title: 'Taslak fiş', value: String(drafts.length), icon: 'ti ti-notes', href })
      tiles.push({
        title: 'Dengesiz taslak',
        value: String(unbalanced),
        icon: 'ti ti-sum',
        href,
        alert: unbalanced > 0,
      })
    }
    links.push({ label: 'Yevmiye fişleri', href: ctx.url('entries.index') })
    links.push({ label: 'Ters kayıtlar', href: ctx.url('reversals.index') })
  }
  links.push({ label: 'Mali yıllar ve dönemler', href: ctx.url('periods.index') })
  if (canAccounts) links.push({ label: 'Hesap planı', href: ctx.url('accounts.index') })
  return respond.view('accounting::workspace', {
    tiles,
    canSetup,
    setupUrl: ctx.url('periods.index'),
    sideLinks: [{ title: 'Kayıtlar', links }],
  })
}
