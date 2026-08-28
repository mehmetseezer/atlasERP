import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product module booted`)
  },

  async activate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Ürün Yönetimi modülü aktif edildi!`)
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Ürün Yönetimi modülü pasife alındı.`)
  },
}