/**
 * AdonisJS 7 uygulama tanımı — HTTP adaptörü (PDF 3.8, ADR-0001).
 *
 * AdonisJS router/middleware zinciri adapter seviyesindedir: iş kuralı yoktur,
 * her route modülün kaydettiği handler'a gider; handler yalnızca komut/sorgu
 * üretip Command/Query Bus'a verir. Atlas Kernel'ı (start/kernel.ts) AtlasProvider
 * içinde 'http' profiliyle açılır; modül route'ları start/routes.ts'te bağlanır.
 */
import { defineConfig } from '@adonisjs/core/app'

export default defineConfig({
  experimental: {},

  commands: [() => import('@adonisjs/core/commands')],

  providers: [
    () => import('@adonisjs/core/providers/app_provider'),
    () => import('@adonisjs/core/providers/vinejs_provider'),
    () => import('@adonisjs/core/providers/edge_provider'),
    () => import('@adonisjs/session/session_provider'),
    () => import('@adonisjs/vite/vite_provider'),
    () => import('@adonisjs/shield/shield_provider'),
    () => import('@adonisjs/static/static_provider'),
    () => import('@adonisjs/cors/cors_provider'),
    () => import('@adonisjs/limiter/limiter_provider'),
    () => import('@adonisjs/transmit/transmit_provider'),
    () => import('./http/atlas_provider.ts'),
  ],

  preloads: [() => import('./start/http.ts'), () => import('./start/routes.ts')],

  metaFiles: [
    { pattern: 'resources/views/**/*.edge', reloadServer: false },
    { pattern: 'public/**', reloadServer: false },
  ],

  hooks: {
    buildStarting: [() => import('@adonisjs/vite/build_hook')],
  },
})
