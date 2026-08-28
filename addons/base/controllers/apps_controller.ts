import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../../app/core/addons/manager.ts'

export default class AppsController {
  /**
   * Modül mağazası & yönetim listesi
   */
  async index({ view }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allAddons = addonManager.getAllDescriptors()

    return view.render('base::apps', { allAddons })
  }

  /**
   * Modül detay & tanımlama sayfası
   */
  async show({ view, params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allAddons = addonManager.getAllDescriptors()
    const addon = allAddons.find((a) => a.manifest.slug === params.slug)

    if (!addon) {
      session.flash('error', `"${params.slug}" modülü bulunamadı.`)
      return response.redirect('/apps')
    }

    // Bu modüle ait ayarlar
    const addonSettings = addonManager.settings.getAll().filter((s) => s.addonSlug === addon.manifest.slug)

    return view.render('base::app_detail', { addon, addonSettings })
  }

  /**
   * Modülü aktifleştir (Migrasyonları çalıştır + activate hook)
   */
  async activate({ params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const result = await addonManager.activateAddon(params.slug)

    if (result.success) {
      session.flash('success', result.message)
    } else {
      session.flash('error', result.message)
    }

    return response.redirect(`/apps/${params.slug}`)
  }

  /**
   * Modülü pasifleştir (deactivate hook)
   */
  async deactivate({ params, response, session }: HttpContext) {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const result = await addonManager.deactivateAddon(params.slug)

    if (result.success) {
      session.flash('success', result.message)
    } else {
      session.flash('error', result.message)
    }

    return response.redirect(`/apps/${params.slug}`)
  }
}
