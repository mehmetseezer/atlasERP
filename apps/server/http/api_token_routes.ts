/**
 * Hesap · API anahtarları (PDF 8.5). Kullanıcı aktif şirket için kendi tokenını üretir ve iptal
 * eder. Kapsam yalnızca kullanıcının o şirkette sahip olduğu izinlerden seçilebilir; token değeri
 * yalnızca üretildiği yanıtta bir kez gösterilir.
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { isAtlasError, ValidationError, __ } from '@atlas/kernel'
import { SecurityTokens } from '@atlas/core-security'
import { atlasApplication } from './atlas_state.ts'

const PERMISSION = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/

async function grantable(
  ctx: HttpContext
): Promise<Array<{ module: string; items: Array<{ name: string; label: string }> }>> {
  const atlas = atlasApplication()
  const principal = ctx.atlas.principal!
  const bridge = atlas.container.resolve(SecurityTokens.IdentityBridge)
  const groups = new Map<string, Array<{ name: string; label: string }>>()
  for (const p of atlas.container.resolve(SecurityTokens.Permissions).list()) {
    if (!(await bridge.can(principal, p.name, ctx.atlas.companyId))) continue
    const list = groups.get(p.owner) ?? []
    list.push({ name: p.name, label: p.label ?? p.name })
    groups.set(p.owner, list)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([module, items]) => ({ module, items }))
}

async function render(
  ctx: HttpContext,
  extra: { newToken?: string; error?: string; values?: Record<string, unknown> } = {}
) {
  const atlas = atlasApplication()
  const p = ctx.atlas.principal!
  const tokens = await atlas.container
    .resolve(SecurityTokens.ApiTokens)
    .list({ userId: p.userId ?? p.id, companyId: ctx.atlas.companyId! })
  const now = new Date().toISOString()
  return ctx.view.render('pages/account/api_tokens', {
    tokens: tokens.map((t) => ({ ...t, state: t.revokedAt ? 'revoked' : t.expiresAt <= now ? 'expired' : 'active' })),
    groups: await grantable(ctx),
    newToken: extra.newToken ?? null,
    error: extra.error ?? null,
    values: extra.values ?? { name: '', days: '90', abilities: [] },
  })
}

const signedIn = (ctx: HttpContext) =>
  !!ctx.atlas?.principal && !!ctx.atlas.companyId && ctx.atlas.principal.kind === 'user'

export function registerApiTokenRoutes(): void {
  router
    .get('/account/api-tokens', async (ctx) => {
      if (!signedIn(ctx)) return ctx.response.redirect().toPath('/')
      return render(ctx)
    })
    .as('account.api-tokens')

  router
    .post('/account/api-tokens', async (ctx) => {
      if (!signedIn(ctx)) return ctx.response.redirect().toPath('/')
      const raw = ctx.request.input('abilities')
      const abilities = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String).filter((a) => PERMISSION.test(a))
      const name = String(ctx.request.input('name') ?? '')
      const days = Number(ctx.request.input('days') ?? 90)
      const values = { name, days: String(ctx.request.input('days') ?? '90'), abilities }
      const allowed = new Set((await grantable(ctx)).flatMap((g) => g.items.map((i) => i.name)))
      if (abilities.some((a) => !allowed.has(a))) {
        ctx.response.status(422)
        return render(ctx, { error: __('Sahip olmadığınız bir izin kapsama eklenemez.'), values })
      }
      const p = ctx.atlas.principal!
      try {
        const { token } = await atlasApplication()
          .container.resolve(SecurityTokens.ApiTokens)
          .issue({ userId: p.userId ?? p.id, companyId: ctx.atlas.companyId!, name, abilities, expiresInDays: days })
        ctx.response.header('Cache-Control', 'no-store')
        return render(ctx, { newToken: token })
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        ctx.response.status(422)
        return render(ctx, { error: error.message, values })
      }
    })
    .as('account.api-tokens.create')

  router
    .post('/account/api-tokens/:id/revoke', async (ctx) => {
      if (!signedIn(ctx)) return ctx.response.redirect().toPath('/')
      const p = ctx.atlas.principal!
      try {
        await atlasApplication()
          .container.resolve(SecurityTokens.ApiTokens)
          .revoke(String(ctx.params.id), p.userId ?? p.id)
      } catch (error) {
        if (!isAtlasError(error)) throw error
        return ctx.response.status(error.httpStatus).send(error.publicMessage)
      }
      return ctx.response.redirect().status(303).toPath('/account/api-tokens')
    })
    .as('account.api-tokens.revoke')
}
