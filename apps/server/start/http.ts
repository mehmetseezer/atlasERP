/**
 * HTTP middleware zinciri — PDF 8.4 istek güvenlik hattının HTTP tarafı.
 * Sıra sabittir:
 *
 *   1 TLS/Proxy        reverse proxy (dağıtım); yalnızca TRUST_PROXY adreslerine güvenilir (config/app.ts)
 *   2 Başlık + CORS    security_headers + shield (CSP/HSTS/frame/nosniff) + cors
 *   3 Limitler         rate_limit (429) → bodyparser limiti (413); giriş uçlarında
 *                      ek olarak middleware.authThrottle (sıkı IP sınırı + hesap/IP kademeli kilit)
 *   4 CSRF             shield (419)
 *   5 Authentication   request_context: oturum → IdentityStore → Principal (401)
 *   6 Company Context  request_context: üyelik doğrulaması (403)
 *   7-11               route izni + Command/Query Bus (doğrulama, yetki, UoW, handler, audit)
 *  12 Yanıt            güvenli başlıklar; hata ayrıntısı sızdırılmaz (exception_handler)
 */
import router from '@adonisjs/core/services/router'
import server from '@adonisjs/core/services/server'

server.errorHandler(() => import('../http/exception_handler.ts'))

server.use([
  () => import('../http/middleware/container_bindings_middleware.ts'),
  () => import('../http/middleware/security_headers_middleware.ts'),
  () => import('@adonisjs/static/static_middleware'),
  () => import('@adonisjs/vite/vite_middleware'),
  () => import('@adonisjs/cors/cors_middleware'),
  () => import('../http/middleware/rate_limit_middleware.ts'),
])

router.use([
  () => import('@adonisjs/core/bodyparser_middleware'),
  () => import('@adonisjs/session/session_middleware'),
  () => import('@adonisjs/shield/shield_middleware'),
  () => import('../http/middleware/turbo_form_middleware.ts'),
  () => import('../http/middleware/request_context_middleware.ts'),
])

/** Route bazlı (named) middleware. */
export const middleware = router.named({
  authThrottle: () => import('../http/middleware/auth_throttle_middleware.ts'),
})
