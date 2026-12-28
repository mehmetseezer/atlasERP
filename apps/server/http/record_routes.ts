/**
 * Kayıt sayfalarının ortak yan paneli (Modül Kitapçığı 02, "Kurallar" 5): Bilgi, Etkinlik, Yazışma ve Ekler. Kayıt türünü
 * modül, kayıt route'undaki `record` ile bildirir; panel ile route aynı izni ister ve kaydı modülün kendi sorgusuyla
 * okur. Kaydı göremeyen kullanıcı yorumunu, ekini ve geçmişini de göremez.
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, AuthorizationError, NotFoundError, ValidationError, __, translated, dateTimeText, numberLocale } from '@atlas/kernel'
import type { HistoryEntry, QueryDefinition, RecordDefinition, RecordTimelineItem } from '@atlas/sdk'
import { RuntimeTokens } from '@atlas/core-runtime'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { attachment, readUploads } from './module_routes.ts'
import { uploadRoutes } from './upload_routes.ts'

const BASE = '/records/:name/:id'

/** Komut adının ilk sözcüğü (`finance.post-invoice.v1` → `post`) ve geçmişteki karşılığı */
const VERBS: Readonly<Record<string, readonly [string, string]>> = translated({
  create: ['Kayıt açıldı', 'ti ti-plus'],
  import: ['İçe aktarıldı', 'ti ti-upload'],
  update: ['Düzenlendi', 'ti ti-pencil'],
  save: ['Düzenlendi', 'ti ti-pencil'],
  set: ['Düzenlendi', 'ti ti-pencil'],
  change: ['Düzenlendi', 'ti ti-pencil'],
  remove: ['Satır kaldırıldı', 'ti ti-trash'],
  generate: ['Üretildi', 'ti ti-refresh'],
  merge: ['Birleştirildi', 'ti ti-arrows-exchange'],
  anonymize: ['Kişisel veriler silindi', 'ti ti-lock'],
  post: ['Kesinleştirildi', 'ti ti-check'],
  confirm: ['Onaylandı', 'ti ti-check'],
  approve: ['Onaylandı', 'ti ti-check'],
  submit: ['Onaya gönderildi', 'ti ti-send'],
  reject: ['Reddedildi', 'ti ti-x'],
  cancel: ['İptal edildi', 'ti ti-ban'],
  close: ['Kapatıldı', 'ti ti-lock'],
  reopen: ['Yeniden açıldı', 'ti ti-lock-open'],
  reverse: ['Ters kaydı alındı', 'ti ti-arrow-back-up'],
  send: ['Gönderildi', 'ti ti-send'],
  resend: ['Yeniden gönderildi', 'ti ti-send'],
  write: ['E-posta yazıldı', 'ti ti-mail'],
  activate: ['Yürürlüğe alındı', 'ti ti-rocket'],
  award: ['Tedarikçi seçildi', 'ti ti-trophy'],
  convert: ['Belgeye dönüştürüldü', 'ti ti-arrow-right'],
  start: ['Başlatıldı', 'ti ti-rocket'],
  review: ['İncelemeye alındı', 'ti ti-search'],
  validate: ['Tamamlandı', 'ti ti-check'],
  return: ['İade edildi', 'ti ti-arrow-back-up'],
  release: ['Serbest bırakıldı', 'ti ti-lock-open'],
  invoice: ['Faturalandı', 'ti ti-file-invoice'],
  bill: ['Faturalandı', 'ti ti-file-invoice'],
  issue: ['Proforma çıkarıldı', 'ti ti-file-text'],
  mark: ['Sonuçlandırıldı', 'ti ti-checks'],
  request: ['Talep edildi', 'ti ti-send'],
  reserve: ['Stok ayrıldı', 'ti ti-box'],
  adjust: ['Maliyet düzeltildi', 'ti ti-adjustments'],
  reprocess: ['Yeniden işlendi', 'ti ti-refresh'],
  skip: ['Atlandı', 'ti ti-arrow-forward'],
  record: ['Kayıt eklendi', 'ti ti-printer'],
})
const OTHER: Readonly<Record<Exclude<HistoryEntry['kind'], 'change'>, readonly [string, string]>> = translated({
  comment: ['Yorum', 'ti ti-message'],
  note: ['Not', 'ti ti-info-circle'],
  attachment: ['Dosya eklendi', 'ti ti-paperclip'],
})

const when = (at: string) => dateTimeText(at)

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(numberLocale())} KB`
    : `${(bytes / 1024 / 1024).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} MB`

function toItem(e: HistoryEntry): RecordTimelineItem {
  const base = { by: e.actorName, at: e.at }
  if (e.kind !== 'change') return { ...base, title: OTHER[e.kind][0], icon: OTHER[e.kind][1], text: e.body ?? '' }
  const verb = /^[a-z0-9_-]+\.([a-z]+)/.exec(e.action ?? '')?.[1] ?? ''
  const [title, icon] = VERBS[verb] ?? [__('İşlem yapıldı'), 'ti ti-refresh']
  return { ...base, title, icon, text: '' }
}

interface OpenRecord {
  readonly record: RecordDefinition
  readonly id: string
  readonly base: string
  /** Kayıt sayfasının adresi */
  readonly page: string
  readonly canEdit: boolean
  /** Modülün sorgusunun bu kullanıcıya döndürdüğü kayıt */
  readonly data: Readonly<Record<string, unknown>>
  readonly canWrite: boolean
}

const DELIVERY = translated({
  queued: { text: 'Gönderiliyor', variant: 'neutral' },
  sent: { text: 'Gönderildi', variant: 'success' },
  failed: { text: 'Gönderilemedi', variant: 'danger' },
} as const)

export function registerRecordRoutes(): void {
  const atlas = atlasApplication()
  const activity = () => atlas.container.resolve(ServicesTokens.Activity)

  /** Kaydı oturumdaki kullanıcının yetkisiyle açar; göremiyorsa route izni ya da modülün sorgusu reddeder. */
  async function open(ctx: HttpContext): Promise<OpenRecord> {
    const { principal, companyId } = ctx.atlas
    if (!principal || !companyId) throw new AuthenticationError(__('Bu işlem için oturum açmanız gerekiyor.'))
    const route = atlas.container.resolve(RuntimeTokens.Presentation).route(String(ctx.params.name))
    const record = route?.definition.record
    if (!route || !record) throw new NotFoundError(__('Kayıt türü bulunamadı.'))
    const authorizer = atlas.container.resolve(SecurityTokens.Authorizer)
    const { access } = route.definition
    if ('permission' in access && !(await authorizer.can(principal, access.permission, companyId)))
      throw new AuthorizationError(__('Bu kayda erişim yetkiniz yok.'))
    const id = String(ctx.params.id)
    const data = await atlas.bus().ask(record.read as QueryDefinition<Record<string, string>, Record<string, unknown> | null>, { [record.key ?? 'id']: id })
    if (!data) throw new NotFoundError(__('Kayıt bulunamadı.'))
    let canEdit = false
    for (const permission of [record.edit].flat()) canEdit ||= await authorizer.can(principal, permission, companyId)
    return {
      record,
      id,
      base: `/records/${route.name}/${encodeURIComponent(id)}`,
      page: route.path.replace(':id', encodeURIComponent(id)),
      canEdit,
      data,
      canWrite: record.messages !== undefined && (await authorizer.can(principal, record.messages.permission, companyId)),
    }
  }

  function requireEdit(r: OpenRecord): void {
    if (!r.canEdit) throw new AuthorizationError(__('Bu kaydın eklerini değiştirme yetkiniz yok.'))
  }

  async function attached(r: OpenRecord, activityId: string) {
    const found = (await activity().attachments(r.record.type, r.id)).find((a) => a.id === activityId)
    if (!found) throw new NotFoundError(__('Ek bulunamadı.'))
    return found
  }

  async function showActivity(ctx: HttpContext, r: OpenRecord, failure?: { error: string; draft: string }) {
    const items = r.record.timeline
      ? await atlas.bus().ask(r.record.timeline, { id: r.id })
      : (await activity().history(r.record.type, r.id)).map(toItem)
    const me = ctx.atlas.principal!.id
    return ctx.view.render('partials/record_activity', {
      base: r.base,
      items: items.map((e) => ({ icon: e.icon, title: e.title, text: [e.by ?? __('Sistem'), e.text].filter(Boolean).join(' · '), time: when(e.at) })),
      following: (await activity().followers(r.record.type, r.id)).includes(me),
      ...failure,
    })
  }

  const FILE_ICONS: ReadonlyArray<readonly [RegExp, string]> = [
    [/pdf$/, 'ti ti-file-type-pdf'],
    [/^image\//, 'ti ti-photo'],
    [/sheet$|csv$/, 'ti ti-file-spreadsheet'],
    [/zip$/, 'ti ti-archive'],
  ]

  async function showFiles(ctx: HttpContext, r: OpenRecord, error?: string) {
    const files = await activity().attachments(r.record.type, r.id)
    return ctx.view.render('partials/record_files', {
      base: r.base,
      canEdit: r.canEdit,
      error,
      files: files.map((f) => ({
        id: f.id,
        name: f.file.name,
        image: f.file.mime.startsWith('image/'),
        opens: f.file.mime.startsWith('image/') || f.file.mime === 'application/pdf',
        icon: FILE_ICONS.find(([mime]) => mime.test(f.file.mime))?.[1] ?? 'ti ti-file-text',
        info: [size(f.file.size), f.by, when(f.at)].filter(Boolean).join(' · '),
      })),
    })
  }

  const correspondence = () => atlas.container.resolve(ServicesTokens.Correspondence)

  /** Yazışması bildirilmemiş kayıtta bu uçlar yoktur. */
  async function openMessages(ctx: HttpContext, write = false): Promise<OpenRecord> {
    const r = await open(ctx)
    if (!r.record.messages) throw new NotFoundError(__('Bu kayıtta yazışma yok.'))
    if (write && !r.canWrite) throw new AuthorizationError(__('Bu kayıttan e-posta yazma yetkiniz yok.'))
    return r
  }

  async function showMessages(ctx: HttpContext, r: OpenRecord, failure?: { values: Record<string, string>; errors: Record<string, string>; error?: string }) {
    const suggested = r.record.messages?.email ? r.data[r.record.messages.email] : undefined
    const messages = await correspondence().list(r.record.type, r.id)
    return ctx.view.render('partials/record_messages', {
      base: r.base,
      canWrite: r.canWrite,
      canSend: correspondence().canSend,
      values: { recipient: typeof suggested === 'string' ? suggested : '', subject: '', body: '' },
      errors: {},
      ...failure,
      messages: messages.map((m) => ({
        id: m.id,
        subject: m.subject,
        body: m.body,
        info: [m.recipient, m.authorName, when(m.createdAt)].filter(Boolean).join(' · '),
        badge: DELIVERY[m.status],
        error: m.error,
        failed: m.status === 'failed',
        files: m.attachments.map((f) => ({ id: f.id, text: `${f.name} (${size(f.size)})` })),
      })),
    })
  }

  router.get(`${BASE}/messages`, async (ctx) => showMessages(ctx, await openMessages(ctx))).as('records.messages')

  router
    .post(`${BASE}/messages`, async (ctx) => {
      const r = await openMessages(ctx, true)
      const values = Object.fromEntries(['recipient', 'subject', 'body'].map((name) => [name, String(ctx.request.input(name) ?? '')]))
      try {
        await correspondence().write(r.record.type, r.id, values)
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        ctx.response.status(422)
        return showMessages(ctx, r, {
          values,
          errors: Object.fromEntries(error.issues.map((x) => [x.path, x.message])),
          ...(error.issues.length ? {} : { error: error.message }),
        })
      }
      return ctx.response.redirect().status(303).toPath(`${r.base}/messages`)
    })
    .as('records.write')

  router
    .get(`${BASE}/messages/:message/files/:file`, async (ctx) => {
      const r = await openMessages(ctx)
      const { file, data } = await correspondence().attachment(r.record.type, r.id, String(ctx.params.message), String(ctx.params.file))
      return attachment(ctx, { filename: file.name, contentType: file.mime, body: data })
    })
    .as('records.message-file')

  router
    .post(`${BASE}/messages/:message/resend`, async (ctx) => {
      const r = await openMessages(ctx, true)
      await correspondence().resend(r.record.type, r.id, String(ctx.params.message))
      return ctx.response.redirect().status(303).toPath(`${r.base}/messages`)
    })
    .as('records.resend')

  router
    .get(`${BASE}/info`, async (ctx) => {
      const r = await open(ctx)
      const { first, last } = await activity().span(r.record.type, r.id)
      return ctx.view.render('partials/record_info', {
        rows: first
          ? [
              { label: __('İlk işlem'), value: when(first.at) },
              { label: __('Yapan'), value: first.by ?? 'Sistem' },
              { label: __('Son işlem'), value: when(last!.at) },
              { label: __('Yapan'), value: last!.by ?? 'Sistem' },
            ]
          : [{ label: __('İşlem'), value: __('Kayıtlı işlem yok') }],
      })
    })
    .as('records.info')

  router.get(`${BASE}/activity`, async (ctx) => showActivity(ctx, await open(ctx))).as('records.activity')

  router
    .post(`${BASE}/comments`, async (ctx) => {
      const r = await open(ctx)
      const body = String(ctx.request.input('body') ?? '')
      try {
        await activity().comment(r.record.type, r.id, body, `${r.page}?panel=activity`)
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        ctx.response.status(422)
        return showActivity(ctx, r, { error: error.message, draft: body })
      }
      return ctx.response.redirect().status(303).toPath(`${r.base}/activity`)
    })
    .as('records.comment')

  router
    .post(`${BASE}/follow`, async (ctx) => {
      const r = await open(ctx)
      const me = ctx.atlas.principal!.id
      if (ctx.request.input('on') === '1') await activity().follow(r.record.type, r.id, me)
      else await activity().unfollow(r.record.type, r.id, me)
      return ctx.response.redirect().status(303).toPath(`${r.base}/activity`)
    })
    .as('records.follow')

  router.get(`${BASE}/files`, async (ctx) => showFiles(ctx, await open(ctx))).as('records.files')

  uploadRoutes.push(`${BASE}/files`)
  router
    .post(`${BASE}/files`, async (ctx) => {
      const r = await open(ctx)
      requireEdit(r)
      const files = (await readUploads(ctx, 'documents')).fileLists.file ?? []
      const failures = files.length ? [] : [__('Dosya seçin.')]
      // Biri reddedilince ötekiler yine eklenir; reddedilenler nedeniyle listelenir.
      for (const file of files) {
        try {
          if (file.error) throw new ValidationError(file.error)
          await activity().upload(r.record.type, r.id, { name: file.name, data: file.bytes })
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error
          failures.push(`${file.name}: ${error.message}`)
        }
      }
      if (failures.length) {
        ctx.response.status(422)
        return showFiles(ctx, r, failures.join(' '))
      }
      return ctx.response.redirect().status(303).toPath(`${r.base}/files`)
    })
    .as('records.attach')

  router
    .get(`${BASE}/files/:file`, async (ctx) => {
      const found = await attached(await open(ctx), String(ctx.params.file))
      const { file, data } = await atlas.container.resolve(ServicesTokens.Files).read(found.file.id)
      return attachment(ctx, { filename: file.name, contentType: file.mime, body: data, inline: ctx.request.qs().view === '1' })
    })
    .as('records.download')

  router
    .get(`${BASE}/files/:file/thumb`, async (ctx) => {
      const found = await attached(await open(ctx), String(ctx.params.file))
      const { mime, data } = await atlas.container.resolve(ServicesTokens.Files).thumbnail(found.file.id)
      return attachment(ctx, { filename: found.file.name, contentType: mime, body: data, inline: true })
    })
    .as('records.thumb')

  router
    .post(`${BASE}/files/:file/hide`, async (ctx) => {
      const r = await open(ctx)
      requireEdit(r)
      await activity().hide((await attached(r, String(ctx.params.file))).id)
      return ctx.response.redirect().status(303).toPath(`${r.base}/files`)
    })
    .as('records.hide')
}
