/** Sabit kıymetler · Çalışma alanı: bekleyen edinimler, süren sayımlar, garantisi biten kıymetler ve bağlantılar. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { CountMachine, ListAssets, ListCounts, ListDepreciationRuns, ListPendingAcquisitions } from '../../../contracts/index.ts'
// atlas:imports


const DAY = 86_400_000
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const money = (value: string) => Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const LINKS = [
  ['assets.asset.read', 'assets.index', 'Sabit kıymetler'],
  ['assets.pending-acquisition.read', 'pending-acquisitions.index', 'Bekleyen edinimler'],
  ['assets.depreciation-run.read', 'depreciation-runs.index', 'Amortisman çalıştırmaları'],
  ['assets.improvement.read', 'improvements.index', 'Değer artışları'],
  ['assets.revaluation.read', 'revaluations.index', 'Yeniden değerlemeler'],
  ['assets.transfer.read', 'transfers.index', 'Kıymet transferleri'],
  ['assets.count.read', 'counts.index', 'Kıymet sayımları'],
  ['assets.disposal.read', 'disposals.index', 'Elden çıkarmalar'],
  ['assets.overview-page.read', 'pages.overview', 'Sabit kıymet panosu'],
  ['assets.asset-class.read', 'classes.index', 'Kıymet sınıfları'],
  ['assets.location.read', 'locations.index', 'Yerler'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const alerts: string[] = []
  const allowed = await Promise.all(LINKS.map(([permission]) => ctx.can(permission)))
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  const today = localDate(new Date())
  if (await ctx.can('assets.pending-acquisition.read')) {
    const open = (await ctx.queries.ask(ListPendingAcquisitions, {})).filter((d) => d.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    tiles.push({ title: 'Bekleyen edinimler', value: String(open.length), icon: 'ti ti-inbox', href: '#pending', highlight: open.length > 0 })
    // İş kuralı 8: 30 günden uzun bekleyen edinim uyarılır.
    const limit = localDate(new Date(Date.now() - 30 * DAY))
    const late = open.filter((d) => localDate(new Date(d.createdAt)) < limit).length
    if (late) alerts.push(`${late} edinim 30 günden uzun süredir karta dönüştürülmeyi bekliyor.`)
    lists.push(
      workspaceList(
        'pending',
        'Bekleyen edinimler',
        ['Fatura', 'Fatura tarihi', 'Açıklama', '#Tutar'],
        open,
        (d) => ({ href: ctx.url('pending-acquisitions.show', { id: d.id }), cells: [d.invoiceNo, dmy(d.invoiceDate), d.description, money(d.amount)] }),
        { more: ctx.url('pending-acquisitions.index'), empty: 'Karta dönüştürülmeyi bekleyen edinim yok.' }
      )
    )
  }
  if (await ctx.can('assets.depreciation-run.read')) {
    const run = (await ctx.queries.ask(ListDepreciationRuns, {})).find((d) => d.period === today.slice(0, 7))
    const value = !run ? 'Yapılmadı' : run.status === 'posted' ? 'Kesinleşti' : 'Taslak'
    tiles.push({ title: 'Bu ayın amortismanı', value, icon: 'ti ti-calculator', href: ctx.url('depreciation-runs.index') })
  }
  if (await ctx.can('assets.count.read')) {
    const running = (await ctx.queries.ask(ListCounts, {})).filter((c) => c.status === 'draft' || c.status === 'counting')
    tiles.push({ title: 'Süren sayımlar', value: String(running.length), icon: 'ti ti-clipboard-check', href: '#counts' })
    lists.push(
      workspaceList(
        'counts',
        'Süren sayımlar',
        ['Sayım', 'Sayım tarihi', 'Durum'],
        running,
        (c) => ({ href: ctx.url('counts.show', { id: c.id }), cells: [c.number, dmy(c.countedOn), CountMachine.states.find((x) => x.id === c.status)?.label ?? c.status] }),
        { more: ctx.url('counts.index'), empty: 'Süren sayım yok.' }
      )
    )
  }
  if (await ctx.can('assets.asset.read')) {
    const href = ctx.url('assets.index')
    const assets = (await ctx.queries.ask(ListAssets, {})).filter((d) => d.status !== 'disposed')
    const soon = localDate(new Date(Date.now() + 30 * DAY))
    const ending = assets.filter((d) => d.warrantyUntil && d.warrantyUntil >= today && d.warrantyUntil <= soon).sort((a, b) => a.warrantyUntil!.localeCompare(b.warrantyUntil!))
    tiles.push(
      { title: 'Garantisi biten kıymetler', value: String(ending.length), icon: 'ti ti-shield', href: '#warranty', highlight: ending.length > 0 },
      { title: 'Sabit kıymetler', value: String(assets.length), icon: 'ti ti-building-factory', href }
    )
    lists.push(
      workspaceList(
        'warranty',
        'Garantisi bitenler',
        ['Kod', 'Kıymet', 'Garanti bitişi'],
        ending,
        (d) => ({ href: ctx.url('assets.show', { id: d.id }), cells: [d.code, d.name, dmy(d.warrantyUntil)] }),
        { more: href, empty: '30 gün içinde garantisi bitecek kıymet yok.' }
      )
    )
  }
  // atlas:tiles
  return respond.view('assets::workspace', {
    workspace: {
      title: 'Sabit kıymetler',
      groups: [{ caption: 'Kayıt', items: (await ctx.can('assets.asset.create')) ? [{ text: 'Yeni kıymet', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('assets.new') }] : [] }],
      alerts,
      tiles,
      lists,
      charts: (await ctx.can('assets.asset.report')) ? ctx.url('assets.report-list') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
