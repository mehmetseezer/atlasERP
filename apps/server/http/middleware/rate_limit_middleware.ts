import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import limiter from '@adonisjs/limiter/services/main'
import env from '../../start/env.ts'
import { atlasApplication } from '../atlas_state.ts'

let warned = false

/** Güvenilmeyen proxy arkasında bütün kullanıcılar tek adres görünür ve aynı sınırı paylaşır: bir kez uyarılır. */
function warnUntrustedProxy(ctx: HttpContext): void {
  const remote = ctx.request.request.socket.remoteAddress
  if (warned || !ctx.request.header('x-forwarded-for') || ctx.request.ip() !== remote) return
  warned = true
  atlasApplication().logger.warn('X-Forwarded-For başlığı güvenilmeyen bir adresten geldi; reverse proxy kullanıyorsanız TRUST_PROXY tanımlayın', { remote })
}

/**
 * PDF 8.4 adım 3: IP bazlı istek sınırı → 429. Gövde ayrıştırılmadan ve
 * oturum okunmadan önce çalışır. Giriş uçlarındaki daha sıkı, hesap + IP
 * bazlı kademeli sınırlama Aşama 6'da (PDF 8.5) eklenir.
 */
export default class RateLimitMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    warnUntrustedProxy(ctx)
    const requests = env.get('RATE_LIMIT_PER_MINUTE', 300)
    await limiter.use({ requests, duration: '1 minute' }).consume(`ip_${ctx.request.ip()}`)
    return next()
  }
}
