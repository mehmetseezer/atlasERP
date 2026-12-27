import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { AuthorizationError, type Principal } from '@atlas/kernel'
import { SESSION_USER_KEY, SecurityTokens } from '@atlas/core-security'
import { RuntimeTokens } from '@atlas/core-runtime'
import { FoundationTokens } from '@atlas/core-kernel'
import { atlasApplication } from '../atlas_state.ts'
import { builderMenu, BUILDER_PERMISSION, menusFor } from '../shell.ts'
import { pageTourOf } from '../tours.ts'
import { ServicesTokens, displayOf, notificationChannel, type UserPreferences } from '@atlas/core-services'

/** API uçları (/api/…) yalnızca Bearer token ile kimlik doğrular; oturum çerezi kullanılmaz. */
export const isApiRequest = (ctx: HttpContext): boolean => ctx.request.url().startsWith('/api/')

/** Oturumda seçili şirketi tutan anahtar. */
export const SESSION_COMPANY_KEY = 'atlas.companyId'
/** Kullanıcı parolasını değiştirmeden ilerleyemez (ADR-0057); girişte yazılır, değişince silinir. */
export const SESSION_MUST_CHANGE_KEY = 'atlas.mustChangePassword'
const MUST_CHANGE_PATHS = new Set(['/account/password', '/account/locale', '/logout', '/health'])

export interface AtlasRequestState {
  readonly correlationId: string
  readonly principal: Principal | undefined
  readonly companyId: string | undefined
  /** İsteğin dili (ADR-0064) */
  readonly locale: string
  /** Kullanıcının seçtiği ayarlar (ADR-0065); oturum yoksa boş */
  readonly preferences: UserPreferences
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    atlas: AtlasRequestState
  }
}

/** Oturum açılmadan seçilen dil; giriş ekranı ve dışarıya açık sayfalar kullanır. */
export const LOCALE_COOKIE = 'atlas_locale'

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/

/**
 * PDF 8.4 adım 5-6 (HTTP tarafı) ve 3.4 Execution Context.
 *
 * 5 · Authentication: oturumdaki kullanıcı kimliği IdentityStore portu
 *     üzerinden Principal'a çevrilir; kullanıcı bulunamazsa oturumdaki kimlik
 *     silinir ve istek kimliksiz devam eder (route/bus 401 verir).
 * 6 · Company Context: oturumda seçili şirket, Principal'ın üyelikleriyle
 *     doğrulanmadan bağlama yazılmaz; geçersizse varsayılan üyeliğe düşülür.
 *
 * Doğrulanan değerler isteğin geri kalanı için salt-okunur Execution
 * Context'e yazılır; bus, repository ve logger aynı bağlamı görür.
 */
export default class RequestContextMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const atlas = atlasApplication()
    const incoming = ctx.request.id()
    const correlationId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : atlas.container.resolve(FoundationTokens.Ids).next()
    // AdonisJS yanıtta X-Request-Id'yi gelen başlıktan kopyalar; güvenli değeri yaz.
    ctx.request.request.headers['x-request-id'] = correlationId
    ctx.response.header('X-Request-Id', correlationId)

    const api = isApiRequest(ctx)
    const bearer = api ? await this.#bearer(ctx) : undefined
    const principal = api ? bearer?.principal : await this.#principal(ctx)
    const companyId = api ? bearer?.companyId : principal ? await this.#company(ctx, principal) : undefined
    const locales = atlas.container.resolve(ServicesTokens.Locales)
    const chosen = !api && principal?.userId ? await atlas.container.resolve(ServicesTokens.Preferences).of(principal.userId) : {}
    const locale = this.#locale(ctx, chosen, api)
    ctx.atlas = Object.freeze({ correlationId, principal, companyId, locale, preferences: chosen })

    if (api) {
      // API isteği: oturum, menü ve görünüm paylaşımı yok; yalnızca bağlam kurulur.
      const userAgent = ctx.request.header('user-agent')
      const client = { ip: ctx.request.ip(), userAgent: userAgent ? userAgent.slice(0, 200) : undefined }
      return atlas.context.run(
        { correlationId, client, locale, ...(principal ? { principal } : {}), ...(companyId ? { companyId } : {}) },
        () => next()
      )
    }

    if (principal && ctx.session.get(SESSION_MUST_CHANGE_KEY) === true && !MUST_CHANGE_PATHS.has(ctx.request.url())) {
      if (ctx.request.url().startsWith('/__transmit/')) return ctx.response.status(403).send('')
      return ctx.response.redirect().status(303).toPath('/account/password')
    }

    const presentation = atlas.container.resolve(RuntimeTokens.Presentation)
    const identity = atlas.container.resolve(SecurityTokens.IdentityBridge)
    const user = principal?.userId ? await identity.user(principal.userId) : undefined
    const companies = principal?.userId ? await identity.companiesOf(principal.userId) : []
    const active = companies.find((c) => c.id === companyId)
    const menus = [
      ...(await locales.run(locale, () => menusFor(presentation.navigation(), principal, identity, companyId))),
      ...(atlas.config.moduleBuilder && principal && (await identity.can(principal, BUILDER_PERMISSION, companyId)) ? [locales.run(locale, builderMenu)] : []),
    ]
    ctx.view.share({
      auth: principal
        ? { user: { id: principal.id, fullName: user?.name ?? principal.userId ?? principal.id, email: user?.email ?? '' } }
        : null,
      activeCompany: companyId ? { id: companyId, ...(active ? { name: active.name } : {}) } : null,
      userCompanies: companies,
      localeChoices: locales.choices(),
      look: { theme: chosen.theme ?? '', motion: chosen.motion ?? '' },
      sidebarMenus: menus,
      // Yalnızca yerleşim çağırır; JSON, indirme ve Turbo Stream yanıtlarında tur okunmaz.
      pageTour: () => pageTourOf(ctx, menus),
      activeAddons: [],
      addonAssets: { styles: [], scripts: [] },
      addonGlobalWidgets: [],
    })

    const userAgent = ctx.request.header('user-agent')
    const client = { ip: ctx.request.ip(), userAgent: userAgent ? userAgent.slice(0, 200) : undefined }
    return atlas.context.run(
      { correlationId, client, locale, display: displayOf(chosen), ...(principal ? { principal } : {}), ...(companyId ? { companyId } : {}) },
      async () => {
        await this.#shareNotifications(ctx, principal, companyId)
        return next()
      }
    )
  }

  /**
   * İsteğin dili: kullanıcının seçimi, oturum yoksa çerez, o da yoksa varsayılan. API isteği `Accept-Language`
   * başlığıyla da dil seçebilir.
   */
  #locale(ctx: HttpContext, chosen: UserPreferences, api: boolean): string {
    const locales = atlasApplication().container.resolve(ServicesTokens.Locales)
    if (api) return (ctx.request.header('accept-language') ?? '').split(',').map((l) => locales.supported(l.trim())).find(Boolean) ?? locales.defaultLocale
    return chosen.locale ?? locales.supported(String(ctx.request.plainCookie(LOCALE_COOKIE) ?? '')) ?? locales.defaultLocale
  }

  /** Zil sayacı ve canlı iletim kanalı (PDF 14.5). Bildirim servisi yoksa zil eski hâliyle kalır. */
  async #shareNotifications(
    ctx: HttpContext,
    principal: Principal | undefined,
    companyId: string | undefined
  ): Promise<void> {
    const atlas = atlasApplication()
    const actor = principal ? (principal.userId ?? principal.id) : undefined
    const notifications = atlas.container.resolveOptional(ServicesTokens.Notifications)
    if (!actor || !companyId || !notifications || ctx.request.url().startsWith('/__transmit/')) {
      ctx.view.share({ realtimeConfig: null })
      return
    }
    ctx.view.share({
      realtimeConfig: {
        unread: await notifications.unreadCount(actor),
        flyout: '/notifications/flyout',
        preferences: '/account/notifications',
        ...(atlas.config.realtimeEnabled ? { notifications: notificationChannel(companyId, actor) } : {}),
      },
    })
  }

  /**
   * PDF 8.5 API token: `Authorization: Bearer atl_…`. Token tek şirkete bağlıdır; kullanıcı pasifse
   * ya da şirket üyeliği kalktıysa token kimlik vermez. Etkin yetki = rol izinleri ∩ token kapsamı.
   */
  async #bearer(ctx: HttpContext): Promise<{ principal: Principal; companyId: string | undefined } | undefined> {
    const header = ctx.request.header('authorization') ?? ''
    const match = /^Bearer\s+(\S+)$/i.exec(header)
    if (!match) return undefined
    const atlas = atlasApplication()
    const verified = await atlas.container.resolve(SecurityTokens.ApiTokens).verify(match[1]!)
    if (!verified) return undefined
    const base = await atlas.container.resolve(SecurityTokens.Identities).findPrincipal(verified.userId)
    if (!base) return undefined
    const principal: Principal = Object.freeze({
      ...base,
      authMethod: 'token' as const,
      tokenAbilities: Object.freeze([...verified.abilities]),
    })
    const resolver = atlas.container.resolve(SecurityTokens.CompanyContext)
    const companyId = await resolver.resolve(principal, verified.companyId).catch((e: unknown) => {
      if (e instanceof AuthorizationError) return undefined
      throw e
    })
    return companyId === verified.companyId ? { principal, companyId } : undefined
  }

  async #principal(ctx: HttpContext): Promise<Principal | undefined> {
    const userId = ctx.session.get(SESSION_USER_KEY)
    if (typeof userId !== 'string' || userId.length === 0) return undefined
    const principal = await atlasApplication().container.resolve(SecurityTokens.Identities).findPrincipal(userId)
    if (!principal) {
      ctx.session.forget(SESSION_USER_KEY)
      ctx.session.forget(SESSION_COMPANY_KEY)
    }
    return principal
  }

  async #company(ctx: HttpContext, principal: Principal): Promise<string | undefined> {
    const resolver = atlasApplication().container.resolve(SecurityTokens.CompanyContext)
    const requested = ctx.session.get(SESSION_COMPANY_KEY)
    try {
      return await resolver.resolve(principal, typeof requested === 'string' ? requested : undefined)
    } catch (error) {
      if (!(error instanceof AuthorizationError)) throw error
      if (typeof requested !== 'string') return undefined
      ctx.session.forget(SESSION_COMPANY_KEY)
      return resolver.resolve(principal, undefined).catch((e) => {
        if (e instanceof AuthorizationError) return undefined
        throw e
      })
    }
  }
}
