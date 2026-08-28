import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Sales models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Sales module booted`)
  },

  async activate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Satış modülü aktif edildi!`)
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Satış modülü pasife alındı.`)
  },
}
