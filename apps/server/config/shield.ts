import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/shield'
import { isPublicLinkRequest } from '../http/public_links.ts'

/**
 * PDF 8.10: CSP, HSTS, X-Content-Type-Options, frame koruması, CSRF.
 * Referrer-Policy start/http.ts'teki güvenlik başlıkları middleware'inde.
 *
 * CSP notu: Alpine.js standart derlemesi ifadeleri `new Function` ile
 * değerlendirdiği için script-src 'unsafe-eval' gerektirir; satır içi
 * script'ler yalnızca istek başına nonce ile çalışır.
 */
const shieldConfig = defineConfig({
  csp: {
    enabled: true,
    directives: {
      defaultSrc: [`'self'`],
      scriptSrc: [`'self'`, '@nonce', `'unsafe-eval'`, '@viteUrl'],
      styleSrc: [`'self'`, `'unsafe-inline'`, '@viteUrl'],
      imgSrc: [`'self'`, 'data:', 'blob:'],
      fontSrc: [`'self'`, 'data:', '@viteUrl'],
      connectSrc: [`'self'`, ...(app.inProduction ? [] : ['ws:', 'wss:'])],
      // Nakliye sefer haritası (Maps Embed API, ADR-0073)
      frameSrc: [`'self'`, 'https://www.google.com/maps/embed/'],
      objectSrc: [`'none'`],
      baseUri: [`'self'`],
      formAction: [`'self'`],
      frameAncestors: [`'none'`],
    },
    reportOnly: false,
  },
  csrf: {
    enabled: true,
    // API uçları çerez kullanmaz (yalnızca Bearer token, PDF 8.5): CSRF yüzeyi yoktur
    // Dışarıya açık bağlantılar oturumu kullanmaz (ADR-0042).
    exceptRoutes: (ctx) => ctx.request.url().startsWith('/api/') || isPublicLinkRequest(ctx),
    enableXsrfCookie: false,
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  },
  xFrame: { enabled: true, action: 'DENY' },
  hsts: { enabled: true, maxAge: '180 days', includeSubDomains: true },
  contentTypeSniffing: { enabled: true },
})

export default shieldConfig
