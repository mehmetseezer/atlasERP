import app from '@adonisjs/core/services/app'
import type { AddonContext } from '../../app/core/addons/types.ts'
import type { AddonManager } from '../../app/core/addons/manager.ts'
import currencyService from './services/currency_service.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Core services registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Core system booted`)
  },

  async ready({ addon }: AddonContext) {
    const manager = (await app.container.make('addon.manager')) as AddonManager
    manager.schedules.registerHandler('base.tcmb_rate_sync', async () => {
      return currencyService.fetchTcmbRates()
    })
    console.log(`[atlas:${addon.manifest.slug}] ✓ System ready`)
  },
}
