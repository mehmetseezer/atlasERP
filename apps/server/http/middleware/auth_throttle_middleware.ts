import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import limiter from '@adonisjs/limiter/services/main'
import { AuthenticationError } from '@atlas/kernel'
import { SecurityTokens } from '@atlas/core-security'
import { atlasApplication } from '../atlas_state.ts'

/** Giriş formlarında hesap adının taşındığı alanlar. */
const ACCOUNT_FIELDS = ['email', 'username', 'account'] as const

function accountOf(ctx: HttpContext): string | undefined {
  for (const field of ACCOUNT_FIELDS) {
    const value = ctx.request.input(field) as unknown
    if (typeof value === 'string' && value.trim() !== '') return value.slice(0, 254)
  }
  return undefined
}

/**
 * Giriş uçları için sıkı sınırlama (PDF 8.4 "oturum ve giriş uçlarında daha
 * sıkı", 8.5 "hesap + IP bazlı kademeli gecikme"):
 *
 * 1. IP başına dakikalık istek sınırı (genel sınırdan sıkı) → 429.
 * 2. LoginThrottle: hesap veya IP kilitliyse istek handler'a ulaşmadan 429 + Retry-After.
 * 3. Handler AuthenticationError fırlatır ya da 401 dönerse başarısız deneme,
 *    başarılı yanıtta hesap sayacı sıfırlanır.
 */
export default class AuthThrottleMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const app = atlasApplication()
    const ip = ctx.request.ip()
    await limiter.use({ requests: app.config.authRateLimitPerMinute, duration: '1 minute' }).consume(`auth_ip_${ip}`)

    const throttle = app.container.resolve(SecurityTokens.LoginThrottle)
    const attempt = { ip, account: accountOf(ctx) }
    throttle.assertAllowed(attempt)
    let result: unknown
    try {
      result = await next()
    } catch (error) {
      if (error instanceof AuthenticationError) throttle.recordFailure(attempt)
      throw error
    }
    const status = ctx.response.getStatus()
    if (status === 401) throttle.recordFailure(attempt)
    else if (status < 400) throttle.recordSuccess(attempt)
    return result
  }
}
