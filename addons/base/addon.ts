import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Core services registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Core system booted`)
  },

  ready({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ System ready`)
  },
}
