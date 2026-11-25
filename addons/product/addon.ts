import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product module booted`)
  },

  /**
   * 🚀 Modül aktif edildiğinde çalışacak yaşam döngüsü kancası
   */
  async activate({ addon, runMigrations }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Ürün Yönetimi modülü aktif ediliyor...`)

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
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Ürün Yönetimi modülü pasife alındı.`)
  },
}
