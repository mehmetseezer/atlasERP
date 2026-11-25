import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../../app/core/addons/manager.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class AppsController {
  /**
   * Modül mağazası & yönetim listesi
   */
  async index({ view }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allAddons = addonManager.getAllDescriptors().map((d) => ({
      ...d,
      hasActiveDependents: addonManager.getActiveDependents(d.manifest.slug).length > 0,
      activeDependents: addonManager.getActiveDependents(d.manifest.slug),
    }))

    return view.render('base::apps', { allAddons })
  }

  /**
   * Modül detay, künye ve bu modüle ait son aktiviteler
   */
  async show({ view, params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allAddons = addonManager.getAllDescriptors()
    const addon = allAddons.find((a) => a.manifest.slug === params.slug)

    if (!addon) {
      session.flash('error', `"${params.slug}" modülü bulunamadı.`)
      return response.redirect('/apps')
    }

    // Bu modüle ait ayarlar, bağımlı çalışan aktif modüller ve son denetim logları
    const [addonSettings, moduleLogs] = await Promise.all([
      addonManager.settings.getAll().filter((s) => s.addonSlug === addon.manifest.slug),
      audit.getForModule(addon.manifest.slug, 8),
    ])

    const activeDependents = addonManager.getActiveDependents(addon.manifest.slug)

    return view.render('base::app_detail', { addon, addonSettings, moduleLogs, activeDependents })
  }

  /**
   * Modülü aktifleştir + Audit Log
   */
  async activate({ params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const result = await addonManager.activateAddon(params.slug)

    if (result.success) {
      await audit.log({
        module: params.slug,
        action: 'Modül Aktifleştirildi',
        summary: `"${params.slug}" modülü sisteme başarıyla aktif edildi.`,
        details:
          result.migrations.length > 0
            ? `${result.migrations.length} migrasyon dosyası işlendi.`
            : 'Migrasyon gerektirmedi.',
        entityType: 'addon',
      })
      session.flash('success', result.message)
    } else {
      session.flash('error', result.message)
    }

    return response.redirect(`/apps/${params.slug}`)
  }

  /**
   * Modülü pasifleştir + Bağımlılık Kontrolü + Audit Log
   */
  async deactivate({ params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const result = await addonManager.deactivateAddon(params.slug)

    if (result.success) {
      await audit.log({
        module: params.slug,
        action: 'Modül Pasife Alındı',
        summary: `"${params.slug}" modülü kullanıcı tarafından pasife alındı.`,
        details: 'Modüle ait rotalar kısıtlandı ve menüden kaldırıldı.',
        entityType: 'addon',
      })
      session.flash('success', result.message)
    } else {
      session.flash('error', result.message)
    }

    return response.redirect(`/apps/${params.slug}`)
  }
}
