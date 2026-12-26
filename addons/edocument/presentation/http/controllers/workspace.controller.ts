/** e-Belge · Çalışma alanı: bekleyen, hatalı ve reddedilen giden belgeler, işlem ve yanıt bekleyen gelen belgeler. */
import {
  WORKSPACE_ROWS,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { GetEDocumentSettings, GetInboxSummary, ListEDocuments, PageInbox, type DocumentStatusDto, type InboxDocumentDto } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
import { DOCUMENT_STATUS } from '../labels.ts'


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canRead, canInbox, canQuery, canSetup, canProvider] = await Promise.all([
    ctx.can('edocument.document.read'),
    ctx.can('edocument.inbox.read'),
    ctx.can('edocument.taxpayer.query'),
    ctx.can('edocument.settings.manage'),
    ctx.can('edocument.provider.manage'),
  ])
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const links: Array<{ label: string; href: string }> = []
  if (canRead) {
    const all = await ctx.queries.ask(ListEDocuments, {})
    const tile = (id: string, title: string, icon: string, statuses: DocumentStatusDto[], alert = false) => {
      const found = all.filter((d) => statuses.includes(d.status))
      const kind = (['earsiv', 'eirsaliye'] as const).find((k) => found.length && found.every((d) => d.kind === k)) ?? 'efatura'
      tiles.push({ title, value: String(found.length), icon, href: `#${id}`, alert: alert && found.length > 0 })
      lists.push(
        workspaceList(
          id,
          title,
          ['Belge', 'Alıcı', 'Tarih', 'Durum', 'Açıklama', '#Tutar'],
          found,
          (d) => ({
            href: ctx.url(`${d.kind}.show`, { id: d.id }),
            cells: [
              d.documentNo || d.sourceNo,
              d.receiverName,
              dmy(d.issueDate),
              { text: DOCUMENT_STATUS[d.status]?.text ?? d.status, badge: DOCUMENT_STATUS[d.status]?.variant ?? 'neutral' },
              d.responseReason || d.statusDetail,
              `${trMoney(d.total)} ${d.currencyCode}`,
            ],
          }),
          // Bağlantı, belgelerin bulunduğu listeyi açar.
          { more: `${ctx.url(`${kind}.index`)}?view=${statuses.includes('error') ? 'problem' : statuses[0]!}`, empty: 'Bu durumda belge yok.' }
        )
      )
    }
    tile('queued', 'Kuyrukta', 'ti ti-clock', ['queued', 'sending'])
    tile('failed', 'Hatalı ya da gönderilemeyen', 'ti ti-alert-triangle', ['error', 'failed'], true)
    tile('rejected', 'Alıcının reddettiği', 'ti ti-x', ['rejected'], true)
    links.push({ label: 'e-Faturalar', href: ctx.url('efatura.index') })
    links.push({ label: 'e-Arşiv faturalar', href: ctx.url('earsiv.index') })
    links.push({ label: 'e-İrsaliyeler', href: ctx.url('eirsaliye.index') })
  }
  if (canInbox) {
    const s = await ctx.queries.ask(GetInboxSummary, {})
    const inbox = async (id: 'todo' | 'waiting', title: string, icon: string, counts: { efatura: number; eirsaliye: number }, alert = false) => {
      const count = counts.efatura + counts.eirsaliye
      const items = (await Promise.all((['efatura', 'eirsaliye'] as const).map(async (kind) => (counts[kind] ? (await ctx.queries.ask(PageInbox, { kind, view: id, grid: { page: 1, perPage: WORKSPACE_ROWS } })).rows : [])))).flat()
      const more = `${ctx.url(counts.eirsaliye && !counts.efatura ? 'inbox-eirsaliye.index' : 'inbox-efatura.index')}?view=${id}`
      const row = (d: InboxDocumentDto) => ({
        href: ctx.url(`inbox-${d.kind}.show`, { id: d.id }),
        cells: [
          d.documentNo,
          d.senderName,
          dmy(d.issueDate),
          d.daysLeft === null ? '' : d.daysLeft <= 2 ? { text: `${Math.max(d.daysLeft, 0)} gün`, badge: 'danger' } : `${d.daysLeft} gün`,
          d.total ? `${trMoney(d.total)} ${d.currencyCode}` : '',
        ],
      })
      tiles.push({ title, value: String(count), icon, href: `#${id}`, alert })
      lists.push(workspaceList(id, title, ['Belge', 'Gönderen', 'Tarih', 'Kalan yanıt süresi', '#Tutar'], items, row, { more, count, empty: 'Bekleyen gelen belge yok.' }))
    }
    await inbox('todo', 'Gelen, işlem bekleyen', 'ti ti-inbox', s.todo)
    await inbox('waiting', 'Yanıt bekleyen', 'ti ti-clock', s.waiting, s.urgent + s.failed > 0)
    links.push({ label: 'Gelen e-Faturalar', href: ctx.url('inbox-efatura.index') })
    links.push({ label: 'Gelen e-İrsaliyeler', href: ctx.url('inbox-eirsaliye.index') })
  }
  if (canQuery) links.push({ label: 'Mükellef sorgula', href: ctx.url('taxpayers.index') })
  let started = true
  if (canSetup) {
    const s = await ctx.queries.ask(GetEDocumentSettings, {})
    started = !!(s.efaturaSince || s.earsivSince || s.eirsaliyeSince)
    links.push({ label: 'e-Belge ayarları', href: ctx.url('settings.show') })
    links.push({ label: 'Seriler', href: ctx.url('series.index') })
  }
  if (canProvider) links.push({ label: 'Entegratör', href: ctx.url('provider.show') })
  // atlas:tiles
  return respond.view('edocument::workspace', {
    start: started ? null : { canSetup, href: ctx.url('settings.show') },
    workspace: { title: 'e-Belge', tiles, lists, links: [{ title: 'Kayıtlar', links }], empty: null },
  })
}
