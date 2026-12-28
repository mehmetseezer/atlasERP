/** e-Belge · Çalışma alanı: kullanıcının yapacağı işler, aciliyet sırasıyla. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSetupStatus, GetWorklist, type WorkKindDto } from '../../../contracts/index.ts'
import { dateTime, str } from '../form-errors.ts'
import { workRow } from '../work.ts'

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canRead, canInbox, canSetup] = await Promise.all([
    ctx.can('edocument.document.read'),
    ctx.can('edocument.inbox.read'),
    ctx.can('edocument.settings.manage'),
  ])
  const [work, setup] = await Promise.all([ctx.queries.ask(GetWorklist, {}), canSetup ? ctx.queries.ask(GetSetupStatus, {}) : null])
  const c = work.counts
  // Kutucuk yalnızca o türden işleri gösterir; belge hangi listedeyse oraya gidilir.
  const only = str(ctx.query.work)
  const filters: ReadonlyArray<{ key: string; works: readonly WorkKindDto[] }> = [
    { key: 'answer', works: ['answer'] },
    { key: 'problem', works: ['fix', 'cancel', 'decide'] },
    { key: 'send', works: ['send'] },
    { key: 'convert', works: ['convert'] },
  ]
  const filter = filters.find((f) => f.key === only)
  const base = ctx.url('workspace.index')
  const items = filter ? work.items.filter((i) => filter.works.includes(i.work)) : work.items
  const tiles: Tile[] = []
  const tile = (title: string, icon: string, count: number, href: string, alert = false) => tiles.push({ title, value: String(count), icon, href, alert: alert && count > 0 })
  if (canInbox) tile(__('Yanıt bekleyen'), 'ti ti-clock', c.answer, `${base}?work=answer`, work.items.some((i) => i.daysLeft !== null && i.daysLeft <= 2))
  if (canRead) tile(__('Sorunlu giden belge'), 'ti ti-alert-triangle', c.fix + c.cancel + c.decide, `${base}?work=problem`, true)
  if (canRead && c.send) tile(__('Elle gönderilecek'), 'ti ti-send', c.send, `${base}?work=send`)
  if (canInbox) tile(__('Kayda alınacak gelen'), 'ti ti-inbox', c.convert, `${base}?work=convert`)
  if (work.drafts !== null) tile(__('Kesinleşecek fatura'), 'ti ti-file-description', work.drafts, ctx.url('pending.show'))
  const total = filter ? filter.works.reduce((sum, w) => sum + c[w], 0) : Object.values(c).reduce((a, b) => a + b, 0)
  const links: Array<{ label: string; href: string }> = []
  if (canRead) links.push({ label: __('Dönem kontrolü'), href: ctx.url('period.show') })
  if (await ctx.can('edocument.taxpayer.query')) links.push({ label: __('Mükellef sorgula'), href: ctx.url('taxpayers.index') })
  if (canSetup) links.push({ label: __('Kurulum rehberi'), href: ctx.url('setup.show') })
  // atlas:tiles
  return respond.view('edocument::workspace', {
    started: setup?.started ?? true,
    setupUrl: ctx.url('setup.show'),
    setupLeft: setup ? setup.steps.filter((s) => !s.done).length : 0,
    testProvider: work.testProvider,
    tiles,
    rows: items.map((i) => workRow(ctx, i)),
    more: total - items.length,
    filtered: !!filter,
    allUrl: base,
    side: [
      ...(work.inbox ? [{ label: __('Gelen belgeler son alındı'), value: dateTime(work.inbox.syncedAt) || __('Henüz alınmadı') }] : []),
      ...(canRead ? [{ label: __('Yolda olan giden belge'), value: String(work.inProgress) }] : []),
    ],
    syncError: work.inbox?.error ?? '',
    sideLinks: [{ title: __('Sık işler'), links }],
  })
}
