/**
 * Platform uçları: bildirim kutusu ve tercihleri (Modül Kitapçığı 02 · Bildirimler) ve canlı
 * iletim (PDF 14.5). Hepsi oturum ve şirket bağlamı ister; kullanıcı yalnızca kendi bildirimini görür.
 */
import { __ } from '@atlas/kernel'
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'

const KIND = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]*$/

function actor(ctx: HttpContext): string | undefined {
  const p = ctx.atlas?.principal
  return p && ctx.atlas.companyId ? (p.userId ?? p.id) : undefined
}

const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
    .map((v) => String(v))
    .filter((v) => KIND.test(v))
    .slice(0, 500)

export function registerNotificationRoutes(): void {
  const atlas = atlasApplication()
  const service = () => atlas.container.resolve(ServicesTokens.Notifications)

  router
    .get('/notifications/flyout', async (ctx) => {
      const userId = actor(ctx)
      if (!userId) return ctx.response.unauthorized(__('Oturum gerekli.'))
      const items = await service().list(userId, { limit: 15 })
      const unread = await service().unreadCount(userId)
      return ctx.view.render('partials/notifications_flyout', { items, unread })
    })
    .as('notifications.flyout')

  router
    .get('/notifications/:id/open', async (ctx) => {
      const userId = actor(ctx)
      if (!userId) return ctx.response.redirect().toPath('/')
      const opened = await service().open(userId, String(ctx.params.id))
      if (!opened) return ctx.response.notFound(__('Bildirim bulunamadı.'))
      const link = opened.link && opened.link.startsWith('/') && !opened.link.startsWith('//') ? opened.link : '/'
      return ctx.response.redirect().status(303).toPath(link)
    })
    .as('notifications.open')

  router
    .post('/notifications/read-all', async (ctx) => {
      const userId = actor(ctx)
      if (!userId) return ctx.response.unauthorized(__('Oturum gerekli.'))
      await service().markRead(userId)
      return ctx.response.redirect().status(303).toPath('/notifications/flyout')
    })
    .as('notifications.read-all')

  router
    .get('/account/notifications', async (ctx) => {
      const userId = actor(ctx)
      if (!userId) return ctx.response.redirect().toPath('/')
      const prefs = await service().preferences(userId)
      const off = new Set(prefs.disabled.map((d) => `${d.kind}|${d.channel}`))
      return ctx.view.render('pages/account/notifications', {
        saved: ctx.request.input('saved') === '1',
        emailEnabled: !!atlas.container.resolveOptional(ServicesTokens.Mailer),
        rows: prefs.kinds.map((kind) => ({
          kind,
          inApp: !off.has(`${kind}|in_app`),
          email: !off.has(`${kind}|email`),
        })),
      })
    })
    .as('account.notifications')

  router
    .post('/account/notifications', async (ctx) => {
      const userId = actor(ctx)
      if (!userId) return ctx.response.redirect().toPath('/')
      const kinds = list(ctx.request.input('kinds'))
      const inApp = new Set(list(ctx.request.input('in_app')))
      const email = new Set(list(ctx.request.input('email')))
      const emailEnabled = !!atlas.container.resolveOptional(ServicesTokens.Mailer)
      for (const kind of kinds) {
        await service().setPreference(userId, kind, 'in_app', inApp.has(kind))
        // Kanal kapalıyken kutular gönderilmez; mevcut e-posta tercihi korunur.
        if (emailEnabled) await service().setPreference(userId, kind, 'email', email.has(kind))
      }
      return ctx.response.redirect().status(303).toPath('/account/notifications?saved=1')
    })
    .as('account.notifications.save')
}
