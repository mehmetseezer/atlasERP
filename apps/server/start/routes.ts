/**
 * Route'lar: modüllerin kaydettiği route'lar (Aşama 4, PDF 3.10) + platform uçları.
 *
 * Public uçlar (PDF 3.7: açıkça listelenir):
 *   GET  /         karşılama / ana sayfa (http/home_routes.ts; oturumsuz açılır, veri göstermez)
 *   GET  /health   READY/degraded durumu (ayrıntı içermez)
 *   GET  /addon-assets/:module/icon.svg   modülün ikonu (addons/<modül>/icon.svg; durağan görsel)
 *   GET  /addon-assets/:module/pages/:file   tasarlanan sayfanın CSS ve JS dosyası (oturum ister)
 *   POST /login    e-posta + parola ile oturum açar (deneme sınırlamalı)
 *   GET, POST /password/forgot, /password/reset/:token   parola sıfırlama (deneme sınırlamalı; http/password_routes.ts)
 *   POST /logout   oturumu kapatır (CSRF korumalı)
 *   POST /company/switch   oturumdaki şirketi değiştirir (üyelik doğrulanır)
 *   POST /_dev/login   yalnızca ATLAS_DEV_LOGIN=true iken (geliştirme)
 *
 * Dışarıya açık bağlantılar (ADR-0042): modülün `publicLink` route'ları; adresteki anahtar tek bir kaydı açar
 *   GET, POST /crm/forms/:token   web formu
 *
 * Yalnızca geliştirme (ATLAS_MODULE_BUILDER=true), oturum ve base.settings.manage izni ister:
 *   /_dev/builder/*   module builder ekranları (http/builder_routes.ts)
 *
 * Oturum isteyen platform uçları (modül dışı):
 *   /home/*                                    ana sayfayı düzenleme (http/home_routes.ts)
 *   /notifications/*, /account/notifications   bildirim kutusu ve tercihleri
 *   /tours/seen                                tanıtım turu: ana sayfada bir kez gösterildi (http/tours.ts)
 *   /__transmit/events|subscribe|unsubscribe   canlı iletim (PDF 14.5; http/realtime.ts)
 *   /system/backups                            yedekleme ayarları (base.backup.manage; http/backup_routes.ts)
 *   /account/settings, /account/preferences    kullanıcının kendi ayarları (ADR-0065)
 *   /account/password                          parola değiştirme (ADR-0057)
 *   /account/api-tokens                        API anahtarları (PDF 8.5)
 *
 * Yalnızca Bearer token ile çalışan uçlar (oturum çerezi kullanılmaz):
 *   /api/v1/me, /api/v1/commands/:name, /api/v1/queries/:name   (http/api_routes.ts)
 */
import router from '@adonisjs/core/services/router'
import { RuntimeTokens } from '@atlas/core-runtime'
import { SESSION_USER_KEY, SecurityTokens } from '@atlas/core-security'
import { userPrincipal, __, sourceText } from '@atlas/kernel'
import { atlasApplication } from '../http/atlas_state.ts'
import { middleware } from './http.ts'
import { routeHandler } from '../http/module_routes.ts'
import { publicLinkRoutes } from '../http/public_links.ts'
import { uploadRoutes } from '../http/upload_routes.ts'
import transmit from '@adonisjs/transmit/services/main'
import { registerHomeRoutes } from '../http/home_routes.ts'
import { registerNotificationRoutes } from '../http/notification_routes.ts'
import { registerListViewRoutes } from '../http/list_views.ts'
import { registerTourRoutes } from '../http/tours.ts'
import { registerRecordRoutes } from '../http/record_routes.ts'
import { registerApiTokenRoutes } from '../http/api_token_routes.ts'
import { registerBackupRoutes } from '../http/backup_routes.ts'
import { registerPasswordRoutes } from '../http/password_routes.ts'
import { registerApiRoutes } from '../http/api_routes.ts'
import { registerRealtimeRoutes } from '../http/realtime.ts'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { registerLocaleRoutes } from '../http/locale_routes.ts'
import { registerPhotoRoutes } from '../http/photo_routes.ts'
import { registerSettingsRoutes } from '../http/settings_routes.ts'
import { SESSION_COMPANY_KEY, SESSION_MUST_CHANGE_KEY } from '../http/middleware/request_context_middleware.ts'

const atlas = atlasApplication()

router
  .get('/health', async ({ response }) => {
    if (atlas.kernel.state !== 'READY') return response.status(503).json({ status: 'starting' })
    // Ayrıntılar (DB, modül, outbox) yalnızca operatör yüzeyinde: console.ts ops:health
    const { status } = await atlas.health.run()
    return response.status(status === 'failed' ? 503 : 200).json({ status })
  })
  .as('health')

router
  .get('/addon-assets/:module/icon.svg', async ({ params, response }) => {
    const icon = atlas.container.resolve(RuntimeTokens.Presentation).icon(String(params.module))
    if (!icon) return response.status(404).send('')
    response.header('Cache-Control', 'private, max-age=3600')
    return response.download(icon.path, true)
  })
  .as('addon.icon')

/** Tasarlanan sayfanın öğe CSS'i ve JS'i (ADR-0016): kaynak koddan gelir, yalnızca oturum açmış kullanıcıya verilir. */
router
  .get('/addon-assets/:module/pages/:file', async ({ params, response, atlas: state }) => {
    const path = state.principal ? atlas.container.resolve(RuntimeTokens.Presentation).pageFile(String(params.module), String(params.file)) : undefined
    if (!path) return response.status(404).send('')
    // Adres içeriğin özetini taşır; içerik değişince adres değişir.
    response.header('Cache-Control', 'private, max-age=31536000, immutable')
    return response.download(path, true)
  })
  .as('addon.page')

if (atlas.config.devLogin) {
  router
    .post('/_dev/login', async ({ session, response }) => {
      // Oturum sabitleme saldırısına karşı girişte oturum kimliği yenilenir (PDF 8.5).
      session.regenerate()
      session.put(SESSION_USER_KEY, DEV_USER_ID)
      session.forget(SESSION_COMPANY_KEY)
      session.forget(SESSION_MUST_CHANGE_KEY)
      return response.redirect().status(303).toPath('/')
    })
    .use(middleware.authThrottle())
    .as('dev.login')
}

const LOGIN_FAILED = sourceText('E-posta veya parola hatalı.')

router
  .post('/login', async ({ request, session, response, view }) => {
    const email = String(request.input('email') ?? '')
      .trim()
      .slice(0, 254)
    const password = String(request.input('password') ?? '').slice(0, 1024)
    const identity = atlas.container.resolve(SecurityTokens.IdentityBridge)
    const user = email ? await identity.findUserByEmail(email) : undefined
    const verified = await atlas.container
      .resolve(SecurityTokens.Credentials)
      .verify(user?.isActive ? user.id : undefined, password)
    const audit = atlas.container.resolve(SecurityTokens.Audit)
    if (!user || !verified) {
      await audit.record({
        action: 'auth.login',
        outcome: 'denied',
        reason: 'geçersiz kimlik bilgisi',
        ...(user ? { resourceType: 'user', resourceId: user.id } : {}),
      })
      response.status(401)
      return view.render('pages/home', {
        signedIn: false,
        devLogin: atlas.config.devLogin,
        loginError: __(LOGIN_FAILED),
        loginEmail: email,
      })
    }
    // Oturum sabitleme saldırısına karşı girişte oturum kimliği yenilenir (PDF 8.5).
    session.regenerate()
    session.put(SESSION_USER_KEY, user.id)
    session.forget(SESSION_COMPANY_KEY)
    if (verified.mustChange) session.put(SESSION_MUST_CHANGE_KEY, true)
    else session.forget(SESSION_MUST_CHANGE_KEY)
    await atlas.context.run(
      { correlationId: request.id() ?? 'login', principal: userPrincipal(user.id, { authMethod: 'session' }) },
      () => audit.record({ action: 'auth.login', outcome: 'success', resourceType: 'user', resourceId: user.id })
    )
    return response.redirect().status(303).toPath('/')
  })
  .use(middleware.authThrottle())
  .as('login')

router
  .post('/company/switch', async ({ request, session, response, atlas: state }) => {
    const companyId = String(request.input('company_id') ?? '')
    if (!state.principal) return response.redirect().status(303).toPath('/')
    const memberships = atlas.container.resolve(SecurityTokens.Memberships)
    if (!companyId || !(await memberships.isMember(state.principal.id, companyId))) {
      return response.status(403).send(__('Bu şirkete erişim yetkiniz yok.'))
    }
    // Yetki bağlamı değişti: oturum kimliği yenilenir (PDF 8.5).
    session.regenerate()
    session.put(SESSION_COMPANY_KEY, companyId)
    return response.redirect().status(303).toPath('/')
  })
  .as('company.switch')

router
  .post('/logout', async ({ session, response }) => {
    session.clear()
    session.regenerate()
    return response.redirect().status(303).toPath('/')
  })
  .use(middleware.authThrottle())
  .as('logout')

registerHomeRoutes()
registerNotificationRoutes()
registerRecordRoutes()
registerListViewRoutes()
registerTourRoutes()
registerPasswordRoutes()
registerLocaleRoutes()
registerSettingsRoutes()
registerPhotoRoutes()
registerBackupRoutes()
registerApiTokenRoutes()
registerApiRoutes()
// @atlas/cli yalnızca geliştirme bağımlılığıdır; kapalıyken hiç yüklenmez.
if (atlas.config.moduleBuilder) (await import('../http/builder_routes.ts')).registerBuilderRoutes()
if (atlas.config.realtimeEnabled)
  registerRealtimeRoutes(transmit as unknown as Parameters<typeof registerRealtimeRoutes>[0], atlas)

for (const route of atlas.container.resolve(RuntimeTokens.Presentation).routes()) {
  if (route.definition.uploads) uploadRoutes.push(route.path)
  if ('publicLink' in route.definition.access) publicLinkRoutes.add(route.path)
  router.route(route.path, [route.method], routeHandler(route)).as(route.name)
}
