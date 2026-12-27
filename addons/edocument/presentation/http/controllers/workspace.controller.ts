/** e-Belge · Çalışma alanı: bekleyen, hatalı ve reddedilen giden belgeler, işlem ve yanıt bekleyen gelen belgeler. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetEDocumentSettings, GetInboxSummary, ListEDocuments, type DocumentStatusDto } from '../../../contracts/index.ts'

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canRead, canInbox, canQuery, canSetup, canProvider] = await Promise.all([
    ctx.can('edocument.document.read'),
    ctx.can('edocument.inbox.read'),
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
      const kind = (['earsiv', 'eirsaliye'] as const).find((k) => found.length && found.every((d) => d.kind === k)) ?? 'efatura'
      tiles.push({
        title,
        value: String(found.length),
        icon,
        href: `${ctx.url(`${kind}.index`)}?view=${statuses.includes('error') ? 'problem' : statuses[0]!}`,
        alert: alert && found.length > 0,
      })
    }
    tile(__('Kuyrukta'), 'ti ti-clock', ['queued', 'sending'])
    tile(__('Hatalı ya da gönderilemeyen'), 'ti ti-alert-triangle', ['error', 'failed'], true)
    tile(__('Alıcının reddettiği'), 'ti ti-x', ['rejected'], true)
    links.push({ label: __('e-Faturalar'), href: ctx.url('efatura.index') })
    links.push({ label: __('e-Arşiv faturalar'), href: ctx.url('earsiv.index') })
    links.push({ label: __('e-İrsaliyeler'), href: ctx.url('eirsaliye.index') })
  }
  if (canInbox) {
    const s = await ctx.queries.ask(GetInboxSummary, {})
    const inboxTile = (title: string, icon: string, counts: { efatura: number; eirsaliye: number }, view: string, alert = false) =>
      tiles.push({
        title,
        value: String(counts.efatura + counts.eirsaliye),
        icon,
        href: `${ctx.url(counts.eirsaliye && !counts.efatura ? 'inbox-eirsaliye.index' : 'inbox-efatura.index')}?view=${view}`,
        alert,
      })
    inboxTile(__('Gelen, işlem bekleyen'), 'ti ti-inbox', s.todo, 'todo')
    inboxTile(s.urgent ? __('Yanıt bekleyen ({urgent} tanesinin süresi doluyor)', { urgent: s.urgent }) : __('Yanıt bekleyen'), 'ti ti-clock', s.waiting, 'waiting', s.urgent + s.failed > 0)
    links.push({ label: __('Gelen e-Faturalar'), href: ctx.url('inbox-efatura.index') })
    links.push({ label: __('Gelen e-İrsaliyeler'), href: ctx.url('inbox-eirsaliye.index') })
  }
  if (canQuery) links.push({ label: __('Mükellef sorgula'), href: ctx.url('taxpayers.index') })
  let started = true
  if (canSetup) {
    const s = await ctx.queries.ask(GetEDocumentSettings, {})
    started = !!(s.efaturaSince || s.earsivSince || s.eirsaliyeSince)
    links.push({ label: __('e-Belge ayarları'), href: ctx.url('settings.show') })
    links.push({ label: __('Seriler'), href: ctx.url('series.index') })
  }
  if (canProvider) links.push({ label: __('Entegratör'), href: ctx.url('provider.show') })
  // atlas:tiles
  return respond.view('edocument::workspace', {
    started,
    tiles,
    setupUrl: ctx.url('settings.show'),
    sideLinks: [{ title: __('Kayıtlar'), links }],
  })
}
