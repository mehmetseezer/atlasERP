import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import limiter from '@adonisjs/limiter/services/main'
import env from '../../start/env.ts'

/**
 * PDF 8.4 adım 3: IP bazlı istek sınırı → 429. Gövde ayrıştırılmadan ve
 * oturum okunmadan önce çalışır. Giriş uçlarındaki daha sıkı, hesap + IP
 * bazlı kademeli sınırlama Aşama 6'da (PDF 8.5) eklenir.
 */
export default class RateLimitMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const requests = env.get('RATE_LIMIT_PER_MINUTE', 300)
    await limiter.use({ requests, duration: '1 minute' }).consume(`ip_${ctx.request.ip()}`)
    return next()
  }
}
