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

    return response.redirect('/apps')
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

    return response.redirect('/apps')
  }
}
