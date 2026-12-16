import env from '../start/env.ts'
import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/core/http'

export const appUrl = env.get('APP_URL')

/** HTTP sunucu ayarları. */
export const http = defineConfig({
  /** Gelen X-Request-Id yoksa üretilir; Execution Context correlationId'si olur (PDF 3.4). */
  generateRequestId: true,
  /** HTML formlarında PUT/PATCH/DELETE için _method alanı. */
  allowMethodSpoofing: true,
  useAsyncLocalStorage: false,
  /** Yalnızca güvenilen proxy'nin X-Forwarded-* başlıkları okunur. */
  trustProxy: () => false,
  cookie: {
    domain: '',
    path: '/',
    maxAge: '2h',
    httpOnly: true,
    secure: app.inProduction,
    sameSite: 'lax',
  },
})
