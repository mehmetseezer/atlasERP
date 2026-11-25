import type { AddonContext } from '../../app/core/addons/types.ts'
import db from '@adonisjs/lucid/services/db'
import { referenceGuard } from '../../app/core/utils/reference_guard.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ ${addon.manifest.name} servisleri kaydedildi`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ ${addon.manifest.name} modülü boot edildi`)
  },

  ready() {
    referenceGuard.register('contact', 'invoicing', 'Faturalar', async (contactId) => {
      const rows = await db.from('invoices').where('contact_id', contactId).count('* as total')
      return Number(rows[0]?.total ?? 0)
    })
  },

  /**
   * 🚀 Modül aktif edildiğinde çalışacak yaşam döngüsü kancası
   */
  async activate({ addon, runMigrations }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 ${addon.manifest.name} aktif ediliyor...`)

    // Geliştirici isteğe bağlı olarak migrasyonları tetikler
    if (runMigrations) {
      const migrations = await runMigrations()
      if (migrations.length > 0) {
        console.log(`[atlas:${addon.manifest.slug}] ✓ ${migrations.length} migrasyon uygulandı.`)
      }
    }
  },

  /**
   * ⏸️ Modül pasife alındığında çalışacak yaşam döngüsü kancası
   */
  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ ${addon.manifest.name} pasife alındı.`)
  },
}
