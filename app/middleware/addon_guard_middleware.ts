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

    // Core platform, auth and settings pages are always allowed
    if (
      currentPath === '/' ||
      currentPath.startsWith('/apps') ||
      currentPath.startsWith('/settings') ||
      currentPath.startsWith('/assets') ||
      currentPath.startsWith('/auth') ||
      currentPath.startsWith('/login') ||
      currentPath.startsWith('/signup') ||
      currentPath.startsWith('/logout') ||
      currentPath.startsWith('/health') ||
      currentPath.startsWith('/api/v1') ||
      currentPath.startsWith('/platform-admin')
    ) {
      return next()
    }

    try {
      const addonManager = (await app.container.make('addon.manager')) as AddonManager
      const check = addonManager.isRouteAllowed(currentPath)

      if (!check.allowed && check.addon) {
        if (check.reason === 'unlicensed') {
          // If request expects JSON (API client), return structured 403 error
          if (request.header('accept')?.includes('application/json')) {
            return response.status(403).json({
              error: 'PLAN_UPGRADE_REQUIRED',
              addon: check.addon.manifest.slug,
              requiredPlan: check.requiredPlan,
              message: `'${check.addon.manifest.name}' modülü mevcut lisans planınız kapsamında değildir. En az '${check.requiredPlan?.toUpperCase()}' paketine yükseltmelisiniz.`,
            })
          }

          session.flash(
            'warning',
            `"${check.addon.manifest.name}" modülü mevcut lisans planınız kapsamında değildir. Bu özelliği kullanmak için en az "${check.requiredPlan?.toUpperCase()}" paketine yükseltmelisiniz.`
          )
          return response.redirect(`/apps/${check.addon.manifest.slug}`)
        }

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
