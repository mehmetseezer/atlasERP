import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../core/addons/manager.ts'

/**
 * 🛡️ AddonGuardMiddleware
 * Pasif durumdaki modüllere gelen istekleri yakalar, sayfaya erişimi engeller
 * ve kullanıcıyı modülün yönetim ekranına yönlendirir.
 */
export default class AddonGuardMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const { request, response, session } = ctx
    const currentPath = request.url()

    // Apps ve Settings sayfaları her zaman erişilebilir olmalıdır
    if (
      currentPath === '/' ||
      currentPath.startsWith('/apps') ||
      currentPath.startsWith('/settings') ||
      currentPath.startsWith('/assets') ||
      currentPath.startsWith('/auth')
    ) {
      return next()
    }

    try {
      const addonManager = (await app.container.make('addon.manager')) as AddonManager
      const check = addonManager.isRouteAllowed(currentPath)

      if (!check.allowed && check.addon) {
        session.flash(
          'warning',
          `"${check.addon.manifest.name}" modülü şu anda pasiftir. Bu sayfayı kullanmak için modülü aktif hale getirmeniz gerekir.`
        )
        return response.redirect(`/apps/${check.addon.manifest.slug}`)
      }
    } catch {
      // AddonManager henüz hazır değilse devam et
    }

    return next()
  }
}
