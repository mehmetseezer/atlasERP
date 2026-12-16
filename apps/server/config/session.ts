import env from '../start/env.ts'
import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/session'
import { atlasSessionStore } from '../http/session_store.ts'

/**
 * PDF 8.5: sunucu tarafı oturum (core_sessions, kimlik hash'li); çerez
 * HttpOnly, Secure (üretim), SameSite=Lax; boşta ve mutlak zaman aşımı.
 */
const sessionConfig = defineConfig({
  enabled: true,
  cookieName: 'atlas_session',
  clearWithBrowser: false,
  age: `${env.get('SESSION_IDLE_MINUTES', 30)}m`,
  cookie: {
    path: '/',
    httpOnly: true,
    secure: app.inProduction,
    sameSite: 'lax',
  },
  store: 'atlas',
  stores: {
    atlas: atlasSessionStore,
  },
})

export default sessionConfig
