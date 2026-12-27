/**
 * JSON API v1 (PDF 8.5 API token, 3.7 Command/Query Bus).
 *
 * Yalnızca `Authorization: Bearer atl_…` ile çalışır; oturum çerezi kabul edilmez, bu yüzden CSRF
 * yüzeyi yoktur. Her çağrı modüllerin yayımladığı sözleşmeye (command/query adı) gider ve tam bus
 * hattından geçer: doğrulama (422), yetki = rol izinleri ∩ token kapsamı (403 + audit), Unit of
 * Work, audit. Public işaretli handler'lar API'den çağrılamaz; yalnızca bir izin bildirenler açıktır.
 *
 *   GET  /api/v1/me                     token sahibi, şirket ve kapsam
 *   POST /api/v1/commands/:name         gövde: komut girdisi (JSON); Idempotency-Key başlığı desteklenir
 *   POST /api/v1/queries/:name          gövde: sorgu girdisi (JSON)
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { defineCommand, defineQuery } from '@atlas/sdk'
import { describeError, isAtlasError, ValidationError, __ } from '@atlas/kernel'
import { MessagingTokens } from '@atlas/core-messaging'
import { atlasApplication } from './atlas_state.ts'

const NAME = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9-]*\.v[0-9]{1,3}$/
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,128}$/

function fail(ctx: HttpContext, status: number, code: string, message: string, issues?: unknown) {
  return ctx.response.status(status).json({ error: { code, message, ...(issues ? { issues } : {}) } })
}

function authenticated(ctx: HttpContext) {
  if (!ctx.atlas?.principal || ctx.atlas.principal.authMethod !== 'token' || !ctx.atlas.companyId) {
    ctx.response.header('WWW-Authenticate', __('Bearer realm="atlas"'))
    return false
  }
  return true
}

function handlerFor(kind: 'command' | 'query', name: string) {
  if (!NAME.test(name)) return undefined
  const bus = atlasApplication().container.resolve(MessagingTokens.Bus)
  const entry = bus.handlers().find((h) => h.name === name && h.kind === kind)
  if (!entry || !('permission' in entry.access)) return undefined
  return entry
}

async function run(ctx: HttpContext, kind: 'command' | 'query') {
  if (!authenticated(ctx)) return fail(ctx, 401, 'UNAUTHENTICATED', __('Geçerli bir API token gerekli.'))
  const name = String(ctx.params.name ?? '')
  if (!handlerFor(kind, name))
    return fail(ctx, 404, 'NOT_FOUND', __('{kind} bulunamadı: {name}', { kind: kind === 'command' ? __('Komut') : __('Sorgu'), name }))
  if (!ctx.request.is(['json']) && ctx.request.hasBody())
    return fail(ctx, 415, 'UNSUPPORTED_MEDIA_TYPE', __('Gövde application/json olmalı.'))
  const input: unknown = ctx.request.hasBody() ? ctx.request.body() : {}
  const key = ctx.request.header('idempotency-key')
  if (key !== undefined && !IDEMPOTENCY.test(key))
    return fail(ctx, 422, 'VALIDATION_FAILED', __('Idempotency-Key 8-128 karakter olmalı.'))
  const bus = atlasApplication().bus()
  try {
    const data =
      kind === 'command'
        ? await bus.dispatch(defineCommand<unknown, unknown>(name), input, key ? { idempotencyKey: key } : undefined)
        : await bus.ask(defineQuery<unknown, unknown>(name), input)
    return ctx.response.status(200).json({ data: data ?? null })
  } catch (error) {
    const d = describeError(error)
    if (!isAtlasError(error)) atlasApplication().logger.error('API çağrısı başarısız', { handler: name, error })
    return fail(ctx, d.httpStatus, d.code, d.message, error instanceof ValidationError ? error.issues : undefined)
  }
}

export function registerApiRoutes(): void {
  router
    .get('/api/v1/me', (ctx) => {
      if (!authenticated(ctx)) return fail(ctx, 401, 'UNAUTHENTICATED', __('Geçerli bir API token gerekli.'))
      const p = ctx.atlas.principal!
      return ctx.response.json({
        data: { userId: p.userId ?? p.id, companyId: ctx.atlas.companyId, abilities: p.tokenAbilities ?? [] },
      })
    })
    .as('api.me')
  router.post('/api/v1/commands/:name', (ctx) => run(ctx, 'command')).as('api.command')
  router.post('/api/v1/queries/:name', (ctx) => run(ctx, 'query')).as('api.query')
}
