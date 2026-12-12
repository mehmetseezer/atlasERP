import app from '@adonisjs/core/services/app'
import type { AddonContext } from '../../app/core/addons/types.ts'
import slaEngineService from './services/sla_engine_service.ts'
import olaEngineService from './services/ola_engine_service.ts'
import helpdeskService from './services/helpdesk_service.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ ${addon.manifest.name} servisleri kaydedildi`)
  },

  async boot({ addon }: AddonContext) {
    try {
      const addonManager = await app.container.make('addon.manager')
      addonManager.schedules.registerHandler('helpdesk.sla_breach_monitor', async () => {
        const errors: string[] = []
        let slaResult = { warnings: 0, breaches: 0 }
        let olaBreaches = 0
        let legacyEscalations = 0

        try {
          slaResult = await slaEngineService.evaluateBreaches()
        } catch (err: unknown) {
          errors.push(`sla: ${err instanceof Error ? err.message : String(err)}`)
        }

        try {
          olaBreaches = await olaEngineService.evaluateBreaches()
        } catch (err: unknown) {
          errors.push(`ola: ${err instanceof Error ? err.message : String(err)}`)
        }

        try {
          const legacy = await helpdeskService.checkAndEscalateSlaViolations()
          legacyEscalations = legacy.escalatedCount
        } catch (err: unknown) {
          errors.push(`legacy: ${err instanceof Error ? err.message : String(err)}`)
        }

        return {
          slaWarnings: slaResult.warnings,
          slaBreaches: slaResult.breaches,
          olaBreaches,
          legacyEscalations,
          errors,
        }
      })
    } catch {
      // Container binding may not be active in isolated unit contexts
    }

    console.log(`[atlas:${addon.manifest.slug}] ✓ ${addon.manifest.name} modülü boot edildi`)
  },

  async activate({ addon, runMigrations }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 ${addon.manifest.name} aktif ediliyor...`)
    if (runMigrations) {
      const migrations = await runMigrations()
      if (migrations.length > 0) {
        console.log(`[atlas:${addon.manifest.slug}] ✓ ${migrations.length} migrasyon uygulandı.`)
      }
    }
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ ${addon.manifest.name} pasife alındı.`)
  },
}
