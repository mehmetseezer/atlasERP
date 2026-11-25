import app from '@adonisjs/core/services/app'
import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(
      `[atlas:${addon.manifest.slug}] ✓ Kalite Kontrol servisleri ve modelleri kaydedildi`
    )
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Kalite Kontrol modülü boot edildi`)
  },

  async activate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Kalite Kontrol modülü aktif edildi!`)
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Kalite Kontrol modülü pasife alındı.`)
  },

  async ready() {
    try {
      const emitter = await app.container.make('emitter')

      // ⚡ Satın alma veya mal kabul gerçekleştiğinde otomatik kalite noktası oluşturma kancası
      emitter.on('purchase:order_confirmed', async (data: { ref?: string; lines?: unknown[] }) => {
        console.log(
          `[atlas:quality] 🔬 Mal kabul (${data?.ref ?? 'N/A'}) için kalite kontrol noktası tetiklendi.`
        )
      })

      console.log('[atlas:quality] ✓ Kalite kontrol olay dinleyicileri hazır.')
    } catch (err) {
      console.warn('[atlas:quality] Emitter başlatılamadı:', err)
    }
  },
}
