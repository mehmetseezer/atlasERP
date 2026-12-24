/** e-Belge · Çalışma alanı: bekleyen, hatalı ve reddedilen belgeler. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetEDocumentSettings, ListEDocuments, type DocumentStatusDto } from '../../../contracts/index.ts'

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canRead, canQuery, canSetup, canProvider] = await Promise.all([
    ctx.can('edocument.document.read'),
    ctx.can('edocument.taxpayer.query'),
    ctx.can('edocument.settings.manage'),
    ctx.can('edocument.provider.manage'),
  ])
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (canRead) {
    const all = await ctx.queries.ask(ListEDocuments, {})
    const tile = (title: string, icon: string, statuses: DocumentStatusDto[], alert = false) => {
      const found = all.filter((d) => statuses.includes(d.status))
      // Kutucuk, belgelerin bulunduğu listeyi açar.
      const route = found.length && found.every((d) => d.kind === 'earsiv') ? 'earsiv.index' : 'efatura.index'
      tiles.push({
        title,
        value: String(found.length),
        icon,
        href: `${ctx.url(route)}?view=${statuses.includes('error') ? 'problem' : statuses[0]!}`,
        alert: alert && found.length > 0,
      })
    }
    tile('Kuyrukta', 'ti ti-clock', ['queued', 'sending'])
    tile('Hatalı ya da gönderilemeyen', 'ti ti-alert-triangle', ['error', 'failed'], true)
    tile('Alıcının reddettiği', 'ti ti-x', ['rejected'], true)
    links.push({ label: 'e-Faturalar', href: ctx.url('efatura.index') })
    links.push({ label: 'e-Arşiv faturalar', href: ctx.url('earsiv.index') })
  }
  if (canQuery) links.push({ label: 'Mükellef sorgula', href: ctx.url('taxpayers.index') })
  let started = true
  if (canSetup) {
    const s = await ctx.queries.ask(GetEDocumentSettings, {})
    started = !!(s.efaturaSince || s.earsivSince)
    links.push({ label: 'e-Belge ayarları', href: ctx.url('settings.show') })
    links.push({ label: 'Seriler', href: ctx.url('series.index') })
  }
  if (canProvider) links.push({ label: 'Entegratör', href: ctx.url('provider.show') })
  // atlas:tiles
  return respond.view('edocument::workspace', {
    started,
    tiles,
    setupUrl: ctx.url('settings.show'),
    sideLinks: [{ title: 'Kayıtlar', links }],
  })
}
