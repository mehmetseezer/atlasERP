import type { HttpContext } from '@adonisjs/core/http'
import { readFile, rm } from 'node:fs/promises'
import type { HttpRequestContext, HttpResponse, PanelSlot, RenderedPanel, RouteDefinition, TurboStream, UploadedFile } from '@atlas/sdk'
import { AuthenticationError, AuthorizationError, InfrastructureError, SYSTEM_PRINCIPAL, ValidationError, __ } from '@atlas/kernel'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens, prepareImage } from '@atlas/core-services'
import { RuntimeTokens, type PresentationRegistry, type RegisteredRoute } from '@atlas/core-runtime'
import { atlasApplication } from './atlas_state.ts'
import { openPublicLink } from './public_links.ts'
import { defaultViewOf, listViewsOf } from './list_views.ts'

const INTERNAL_FIELDS = new Set(['_csrf', '_method'])
const TURBO_STREAM = 'text/vnd.turbo-stream.html'
const MAX_IMPORT_BYTES = 5 * 1024 * 1024
/** Tarayıcıda açılmasında sakınca olmayan türler; betik çalıştırabilen (SVG, HTML, XML) hiçbir tür yoktur. */
const INLINE = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/

type UploadKind = NonNullable<RouteDefinition['uploads']>

/** Kurulumun dosya sınırı (MB); yükleme alanı da bunu gösterir. */
export const uploadMaxMb = (): number => atlasApplication().config.uploadMaxMb

/** Kabul edilen dosyanın saklanacak adı ve içeriği; reddedilirse nedeni */
async function accept(kind: UploadKind, name: string, size: number, read: () => Promise<Uint8Array>): Promise<{ name: string; bytes: Uint8Array; error?: string }> {
  try {
    if (size > uploadMaxMb() * 1024 * 1024) throw new ValidationError(__('Dosya çok büyük (en fazla {max} MB).', { max: uploadMaxMb() }))
    const bytes = await read()
    if (kind !== 'images' && kind !== 'print-images') return { name, bytes }
    const image = await prepareImage({ name, data: bytes }, { print: kind === 'print-images' })
    return { name: image.name, bytes: image.data }
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error
    return { name, bytes: new Uint8Array(), error: error.message }
  }
}

/** Yüklenen dosyaları belleğe okur ve geçici dosyaları siler (yalnızca `uploads` route'ları). */
export async function readUploads(ctx: HttpContext, kind: UploadKind): Promise<Pick<HttpRequestContext, 'files' | 'fileLists'>> {
  const lists: Record<string, UploadedFile[]> = {}
  const all = ctx.request.allFiles() as Record<string, unknown>
  try {
    for (const [field, value] of Object.entries(all)) {
      for (const file of (Array.isArray(value) ? value : [value]) as Array<
        { tmpPath?: string; clientName: string; size: number; type?: string; subtype?: string } | undefined
      >) {
        if (!file?.tmpPath) continue
        const read = async () => new Uint8Array(await readFile(file.tmpPath!))
        if (kind === true && file.size > MAX_IMPORT_BYTES)
          throw new ValidationError(__('Dosya en çok {max} MB olabilir.', { max: MAX_IMPORT_BYTES / 1024 / 1024 }), [{ path: field, message: __('dosya çok büyük') }])
        const accepted = kind === true ? { name: file.clientName, bytes: await read() } : await accept(kind, file.clientName, file.size, read)
        ;(lists[field] ??= []).push(
          Object.freeze({
            ...accepted,
            size: file.size,
            contentType: file.type && file.subtype ? `${file.type}/${file.subtype}` : 'application/octet-stream',
          })
        )
      }
    }
  } finally {
    for (const value of Object.values(all)) {
      for (const f of (Array.isArray(value) ? value : [value]) as Array<{ tmpPath?: string }>)
        if (f?.tmpPath) await rm(f.tmpPath, { force: true })
    }
  }
  return {
    files: Object.freeze(Object.fromEntries(Object.entries(lists).map(([field, files]) => [field, files[0]!]))),
    fileLists: Object.freeze(lists),
  }
}

/**
 * Modül route'larını AdonisJS router'ına bağlayan adaptör (PDF 3.8).
 * Her istek için: route izni (kimlik → 401, izin → 403; PDF 8.4 adım 5 ve 8'in
 * HTTP katmanındaki karşılığı) → framework'süz HttpRequestContext →
 * modül handler'ı (yalnızca komut/sorgu üretir; bus aynı denetimleri ayrıca
 * yapar) → yanıt (Edge view, Turbo Stream, yönlendirme, JSON).
 */
export function routeHandler(route: RegisteredRoute) {
  return async (ctx: HttpContext) => {
    const atlas = atlasApplication()
    const access = route.definition.access
    if ('permission' in access) {
      const user = ctx.atlas.principal
      if (!user) throw new AuthenticationError(__('Bu sayfa için oturum açmanız gerekiyor.'))
      const allowed = await atlas.container
        .resolve(SecurityTokens.Authorizer)
        .can(user, access.permission, ctx.atlas.companyId)
      if (!allowed) throw new AuthorizationError(__('Bu sayfaya erişim yetkiniz yok.'))
    }
    const link = 'publicLink' in access ? await openPublicLink(ctx, route, access.publicLink) : undefined
    // Dışarıya açık bağlantıda ziyaretçinin oturumu varsa bile kullanılmaz.
    const principal = link ? undefined : ctx.atlas.principal
    const preferred = await defaultViewOf(ctx, route)
    if (preferred) return ctx.response.redirect().status(303).toPath(preferred)
    const presentation = atlas.container.resolve(RuntimeTokens.Presentation)
    const bus = atlas.bus()
    const body = Object.fromEntries(Object.entries(ctx.request.body()).filter(([key]) => !INTERNAL_FIELDS.has(key)))
    const request: HttpRequestContext = Object.freeze({
      method: route.method,
      path: ctx.request.url(),
      params: Object.freeze({ ...(ctx.params as Record<string, string>) }),
      query: Object.freeze({ ...ctx.request.qs() }),
      body: Object.freeze(body),
      ...(route.definition.uploads ? await readUploads(ctx, route.definition.uploads) : { files: Object.freeze({}), fileLists: Object.freeze({}) }),
      turboFrame: ctx.request.header('turbo-frame') ?? undefined,
      acceptsTurboStream: (ctx.request.header('accept') ?? '').includes(TURBO_STREAM),
      userId: principal?.userId ?? undefined,
      linkedId: link?.resourceId,
      commands: bus,
      queries: bus,
      panels: async (slot: PanelSlot<unknown>, input: unknown) => {
        const authorizer = atlas.container.resolve(SecurityTokens.Authorizer)
        const loaded = await atlas.container.resolve(ServicesTokens.Extensions).loadPanels(slot.name, input, {
          principal,
          can: async (p, permission) => authorizer.can(p, permission, ctx.atlas.companyId),
          queries: bus,
          onError: (panel, error) =>
            atlas.logger.error('panel yüklenemedi', {
              panel,
              slot: slot.name,
              error,
            }),
        })
        const rendered: RenderedPanel[] = []
        for (const p of loaded) {
          // Katkı yapan modül yalnızca kendi şablonunu render eder (kayıtta doğrulandı).
          const html = await ctx.view.render(p.template, { ...p.data })
          rendered.push({ id: p.id, title: p.title, html })
        }
        return rendered
      },
      can: async (permission: string) =>
        !!principal &&
        (await atlas.container
          .resolve(SecurityTokens.Authorizer)
          .can(principal, permission, ctx.atlas.companyId)),
      url: (name: string, params?: Readonly<Record<string, string | number>>) =>
        urlFor(presentation, `${route.owner}.${name}`, params),
      fullUrl: (name: string, params?: Readonly<Record<string, string | number>>) =>
        `${atlas.config.appUrl.replace(/\/$/, '')}${urlFor(presentation, `${route.owner}.${name}`, params)}`,
    })
    const response = await (link
      ? atlas.context.run(
          { correlationId: ctx.atlas.correlationId, client: { ip: ctx.request.ip(), userAgent: ctx.request.header('user-agent')?.slice(0, 200) }, principal: SYSTEM_PRINCIPAL, companyId: link.companyId },
          () => route.definition.handle(request)
        )
      : route.definition.handle(request))
    return send(ctx, route, response)
  }
}

export function urlFor(
  presentation: PresentationRegistry,
  fullName: string,
  params: Readonly<Record<string, string | number>> = {}
): string {
  const target = presentation.route(fullName)
  if (!target) throw new InfrastructureError(`Route bulunamadı: ${fullName}`)
  return target.path.replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
    const value = params[key]
    if (value === undefined) throw new InfrastructureError(`${fullName}: "${key}" parametresi eksik`)
    return encodeURIComponent(String(value))
  })
}

function assertTemplate(route: RegisteredRoute, template: string): void {
  // Modül yalnızca kendi görünüm diskini ve paylaşılan UI kütüphanesini render eder.
  if (!template.startsWith(`${route.owner}::`) && !template.startsWith('ui::')) {
    throw new InfrastructureError(`${route.name}: "${template}" şablonu modülün namespace'i dışında.`)
  }
}

async function renderStream(ctx: HttpContext, route: RegisteredRoute, stream: TurboStream): Promise<string> {
  const target = escapeAttribute(stream.target)
  if (stream.action === 'remove') return `<turbo-stream action="remove" target="${target}"></turbo-stream>`
  if (!stream.template)
    throw new InfrastructureError(`${route.name}: "${stream.action}" Turbo Stream için şablon gerekli.`)
  assertTemplate(route, stream.template)
  const html = await ctx.view.render(stream.template, {
    ...(stream.data ?? {}),
  })
  return `<turbo-stream action="${stream.action}" target="${target}"><template>${html}</template></turbo-stream>`
}

async function send(ctx: HttpContext, route: RegisteredRoute, response: HttpResponse) {
  switch (response.kind) {
    case 'view': {
      assertTemplate(route, response.template)
      ctx.response.status(response.status ?? 200)
      const record = atlasApplication()
        .container.resolve(RuntimeTokens.Presentation)
        .recordRoute(route.path, (response.status ?? 200) >= 400)
      const listViews = await listViewsOf(ctx, route)
      if (listViews) ctx.view.share({ listViews })
      const id = String(ctx.params.id ?? '')
      if (record && id) {
        const tab = String(ctx.request.qs().panel ?? '')
        ctx.view.share({ recordPanel: { base: `/records/${record.name}/${encodeURIComponent(id)}`, tab, messages: record.definition.record?.messages !== undefined } })
      }
      return ctx.view.render(response.template, { ...(response.data ?? {}) })
    }
    case 'redirect': {
      // Açık yönlendirme yok: yalnızca uygulama içi mutlak yol.
      if (!response.to.startsWith('/') || response.to.startsWith('//')) {
        throw new InfrastructureError(`${route.name}: yalnızca uygulama içi yönlendirme yapılabilir.`)
      }
      return ctx.response
        .redirect()
        .status(response.status ?? 303)
        .toPath(response.to)
    }
    case 'json':
      return ctx.response.status(response.status ?? 200).json(response.body)
    case 'download':
      return attachment(ctx, response)
    case 'turbo-stream': {
      const parts: string[] = []
      for (const stream of response.streams) parts.push(await renderStream(ctx, route, stream))
      ctx.response.status(response.status ?? 200).header('Content-Type', `${TURBO_STREAM}; charset=utf-8`)
      return parts.join('\n')
    }
  }
}

/** Yanıtı dosya olarak yazar (adı Türkçe karakterlerini korur). `inline` istenmedikçe içerik tarayıcıda açılmaz. */
export function attachment(
  ctx: HttpContext,
  file: { readonly filename: string; readonly contentType: string; readonly body: string | Uint8Array; readonly inline?: boolean }
): string | Buffer {
  const ascii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const inline = file.inline === true && INLINE.test(file.contentType)
  ctx.response
    .status(200)
    .header('Content-Type', file.contentType)
    .header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`)
    .header('Cache-Control', inline ? 'private, max-age=3600' : 'no-store')
  return typeof file.body === 'string' ? file.body : Buffer.from(file.body)
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
