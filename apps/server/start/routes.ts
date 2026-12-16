/**
 * Route'lar: modüllerin kaydettiği route'lar (Aşama 4, PDF 3.10) + platform uçları.
 *
 * Public uçlar (PDF 3.7: açıkça listelenir):
 *   GET  /         karşılama / ana sayfa (oturumsuz da açılır, veri göstermez)
 *   GET  /health   READY/degraded durumu (ayrıntı içermez)
 *   POST /logout   oturumu kapatır (CSRF korumalı)
 *   POST /_dev/login   yalnızca ATLAS_DEV_LOGIN=true iken (geliştirme)
 */
import router from '@adonisjs/core/services/router'
import { RuntimeTokens } from '@atlas/core-runtime'
import { SESSION_USER_KEY } from '@atlas/core-security'
import { atlasApplication } from '../http/atlas_state.ts'
import { middleware } from './http.ts'
import { routeHandler } from '../http/module_routes.ts'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { SESSION_COMPANY_KEY } from '../http/middleware/request_context_middleware.ts'

const atlas = atlasApplication()

router
  .get('/', async ({ view, atlas: state }) => view.render('pages/home', { signedIn: !!state.principal, devLogin: atlas.config.devLogin }))
  .as('home')

router
  .get('/health', async ({ response }) => {
    if (atlas.kernel.state !== 'READY') return response.status(503).json({ status: 'starting' })
    // Ayrıntılar (DB, modül, outbox) yalnızca operatör yüzeyinde: console.ts ops:health
    const { status } = await atlas.health.run()
    return response.status(status === 'failed' ? 503 : 200).json({ status })
  })
  .as('health')

if (atlas.config.devLogin) {
  router
    .post('/_dev/login', async ({ session, response }) => {
      // Oturum sabitleme saldırısına karşı girişte oturum kimliği yenilenir (PDF 8.5).
      session.regenerate()
      session.put(SESSION_USER_KEY, DEV_USER_ID)
      session.forget(SESSION_COMPANY_KEY)
      return response.redirect().status(303).toPath('/')
    })
    .use(middleware.authThrottle())
    .as('dev.login')
}

router
  .post('/logout', async ({ session, response }) => {
    session.clear()
    session.regenerate()
    return response.redirect().status(303).toPath('/')
  })
  .use(middleware.authThrottle())
  .as('logout')

for (const route of atlas.container.resolve(RuntimeTokens.Presentation).routes()) {
  router.route(route.path, [route.method], routeHandler(route)).as(route.name)
}
