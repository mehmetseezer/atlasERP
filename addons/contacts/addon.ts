import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Contact models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Contact module booted`)
  },

  async activate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Rehber & Cari modülü aktif edildi!`)
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Rehber & Cari modülü pasife alındı.`)
  },
}
