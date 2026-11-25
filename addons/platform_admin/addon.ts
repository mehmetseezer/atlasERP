import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Platform Admin services registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Platform Admin module booted`)
  },
}
