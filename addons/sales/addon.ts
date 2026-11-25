import type { AddonContext } from '../../app/core/addons/types.ts'
import db from '@adonisjs/lucid/services/db'
import { referenceGuard } from '../../app/core/utils/reference_guard.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Sales models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Sales module booted`)
  },

  ready() {
    referenceGuard.register('contact', 'sales', 'Satış Siparişleri', async (contactId) => {
      const rows = await db.from('sales_orders').where('contact_id', contactId).count('* as total')
      return Number(rows[0]?.total ?? 0)
    })
  },

  /**
   * 🚀 Modül aktif edildiğinde çalışacak yaşam döngüsü kancası
   */
  async activate({ addon, runMigrations }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Satış modülü aktif ediliyor...`)

    // 1. Modüle ait veritabanı migrasyonlarını çalıştır
    if (runMigrations) {
      const migrations = await runMigrations()
      if (migrations.length > 0) {
        console.log(
          `[atlas:${addon.manifest.slug}] ✓ ${migrations.length} migrasyon dosyası başarıyla uygulandı.`
        )
      }
    }
  },

  /**
   * ⏸️ Modül pasife alındığında çalışacak yaşam döngüsü kancası
   */
  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Satış modülü pasife alındı.`)
  },
}
