import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { AuthorizationError, type Principal } from '@atlas/kernel'
import { SESSION_USER_KEY, SecurityTokens } from '@atlas/core-security'
import { RuntimeTokens } from '@atlas/core-runtime'
import { FoundationTokens } from '@atlas/core-kernel'
import { atlasApplication } from '../atlas_state.ts'
import { menusFor } from '../shell.ts'
import { ServicesTokens, notificationChannel } from '@atlas/core-services'

/** Oturumda seçili şirketi tutan anahtar. */
export const SESSION_COMPANY_KEY = 'atlas.companyId'

export interface AtlasRequestState {
  readonly correlationId: string
  readonly principal: Principal | undefined
  readonly companyId: string | undefined
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    atlas: AtlasRequestState
  }
}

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

    const principal = await this.#principal(ctx)
    const companyId = principal ? await this.#company(ctx, principal) : undefined
    ctx.atlas = Object.freeze({ correlationId, principal, companyId })

    const presentation = atlas.container.resolve(RuntimeTokens.Presentation)
    const identity = atlas.container.resolve(SecurityTokens.IdentityBridge)
    const user = principal?.userId ? await identity.user(principal.userId) : undefined
    const companies = principal?.userId ? await identity.companiesOf(principal.userId) : []
    const active = companies.find((c) => c.id === companyId)
    ctx.view.share({
      auth: principal
        ? { user: { id: principal.id, fullName: user?.name ?? principal.userId ?? principal.id, email: user?.email ?? '' } }
        : null,
      activeCompany: companyId ? { id: companyId, ...(active ? { name: active.name } : {}) } : null,
      userCompanies: companies,
      sidebarMenus: await menusFor(presentation.navigation(), principal, identity, companyId),
      activeAddons: [],
      addonAssets: { styles: [], scripts: [] },
      addonGlobalWidgets: [],
    })

    const userAgent = ctx.request.header('user-agent')
    const client = { ip: ctx.request.ip(), userAgent: userAgent ? userAgent.slice(0, 200) : undefined }
    return atlas.context.run(
      { correlationId, client, ...(principal ? { principal } : {}), ...(companyId ? { companyId } : {}) },
      async () => {
        await this.#shareNotifications(ctx, principal, companyId)
        return next()
      }
    )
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
