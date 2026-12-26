import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * PDF 8.4 adım 2 ve 12 / 8.10: shield'in kapsamadığı güvenlik başlıkları.
 * (CSP, HSTS, X-Frame-Options, X-Content-Type-Options shield tarafından.)
 */
export default class SecurityHeadersMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    ctx.response.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    // Kamera yalnızca kendi sayfalarımızda: barkod okutma (mobil sayım, transfer).
    ctx.response.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()')
    ctx.response.header('Cross-Origin-Opener-Policy', 'same-origin')
    ctx.response.removeHeader('X-Powered-By')
    return next()
  }
}
