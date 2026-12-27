/**
 * Hesap · Parola (ADR-0057). Kullanıcı kendi parolasını değiştirir ya da e-postayla gelen bağlantıyla sıfırlar.
 * Yöneticinin "ilk girişte değiştirsin" dediği kullanıcı, parolasını değiştirene kadar başka sayfa açamaz
 * (request_context_middleware).
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { ValidationError, __ } from '@atlas/kernel'
import { SESSION_USER_KEY, SecurityTokens } from '@atlas/core-security'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { middleware } from '../start/http.ts'
import { SESSION_COMPANY_KEY, SESSION_MUST_CHANGE_KEY } from './middleware/request_context_middleware.ts'

const MAX = 1024
const field = (ctx: HttpContext, name: string) => String(ctx.request.input(name) ?? '').slice(0, MAX)
const passwords = () => atlasApplication().container.resolve(ServicesTokens.Passwords)

/** Yeni parola alanlarının hataları; ikisi aynı değilse kural denetimine geçilmez. */
async function attempt(ctx: HttpContext, run: (password: string) => Promise<void>): Promise<Record<string, string> | undefined> {
  const password = field(ctx, 'password')
  if (password !== field(ctx, 'confirmation')) return { confirmation: __('iki parola aynı değil') }
  try {
    await run(password)
    return undefined
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error
    return { password: error.issues.map((i) => i.message).join('; ') || error.message }
  }
}

export function registerPasswordRoutes(): void {
  const signedInUser = (ctx: HttpContext) => (ctx.atlas.principal?.kind === 'user' ? (ctx.atlas.principal.userId ?? ctx.atlas.principal.id) : undefined)
  const page = (ctx: HttpContext, extra: { errors?: Record<string, string>; saved?: boolean } = {}) =>
    ctx.view.render('pages/account/password', {
      errors: extra.errors ?? {},
      saved: extra.saved ?? false,
      forced: ctx.session.get(SESSION_MUST_CHANGE_KEY) === true,
    })

  router
    .get('/account/password', async (ctx) => {
      if (!signedInUser(ctx)) return ctx.response.redirect().toPath('/')
      return page(ctx, { saved: ctx.request.qs().saved === '1' })
    })
    .as('account.password')

  router
    .post('/account/password', async (ctx) => {
      const userId = signedInUser(ctx)
      if (!userId) return ctx.response.redirect().status(303).toPath('/')
      const { container } = atlasApplication()
      const email = (await container.resolve(SecurityTokens.IdentityBridge).user(userId))?.email
      // Açık kalmış oturumdan parola denemesi, girişteki hesap kilidini paylaşır
      const throttle = container.resolve(SecurityTokens.LoginThrottle)
      const source = { ip: ctx.request.ip(), account: email }
      throttle.assertAllowed(source)
      const current = field(ctx, 'current')
      let errors: Record<string, string> | undefined
      if (!(await container.resolve(SecurityTokens.Credentials).verify(userId, current))) {
        throttle.recordFailure(source)
        errors = { current: __('mevcut parola hatalı') }
      } else {
        throttle.recordSuccess(source)
        errors = await attempt(ctx, (password) => passwords().change(userId, current, password))
      }
      if (errors) {
        ctx.response.status(422)
        return page(ctx, { errors })
      }
      // Bütün oturumlar kapandı; bu tarayıcı yeni bir oturum kimliğiyle devam eder (PDF 8.5).
      ctx.session.forget(SESSION_MUST_CHANGE_KEY)
      ctx.session.regenerate()
      return ctx.response.redirect().status(303).toPath('/account/password?saved=1')
    })
    .use(middleware.authThrottle())
    .as('account.password.update')

  const forgot = (ctx: HttpContext, sent: boolean) => ctx.view.render('pages/password_forgot', { sent, canReset: passwords().canReset })

  router.get('/password/forgot', async (ctx) => forgot(ctx, false)).as('password.forgot')

  router
    .post('/password/forgot', async (ctx) => {
      // Alanın adı bilerek "email" değildir: authThrottle o hesabın başarısız giriş sayacını sıfırlardı.
      const address = field(ctx, 'address').trim().slice(0, 254)
      if (passwords().canReset && address) {
        const user = await atlasApplication().container.resolve(SecurityTokens.IdentityBridge).findUserByEmail(address)
        await passwords().requestReset(user?.isActive ? user.id : undefined)
      }
      return forgot(ctx, true)
    })
    .use(middleware.authThrottle())
    .as('password.forgot.send')

  /** Adres anahtarı taşır: başka siteye ve önbelleğe gitmez. */
  const reset = (ctx: HttpContext, state: { valid: boolean; errors?: Record<string, string> }) => {
    ctx.response.header('Referrer-Policy', 'no-referrer')
    ctx.response.header('Cache-Control', 'no-store')
    if (!state.valid) ctx.response.status(410)
    return ctx.view.render('pages/password_reset', { errors: {}, ...state })
  }

  router
    .get('/password/reset/:token', async (ctx) => reset(ctx, { valid: !!(await passwords().resetUser(String(ctx.params.token))) }))
    .as('password.reset')

  router
    .post('/password/reset/:token', async (ctx) => {
      let used = false
      const errors = await attempt(ctx, async (password) => {
        used = await passwords().reset(String(ctx.params.token), password)
      })
      if (errors) {
        const valid = !!(await passwords().resetUser(String(ctx.params.token)))
        if (valid) ctx.response.status(422)
        return reset(ctx, { valid, errors })
      }
      if (!used) return reset(ctx, { valid: false })
      for (const key of [SESSION_USER_KEY, SESSION_COMPANY_KEY, SESSION_MUST_CHANGE_KEY]) ctx.session.forget(key)
      ctx.session.regenerate()
      return ctx.response.redirect().status(303).toPath('/?password=reset')
    })
    .use(middleware.authThrottle())
    .as('password.reset.save')
}
