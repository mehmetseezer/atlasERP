import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product Hub (PIM/PLM) services registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Product Hub (PIM/PLM) module booted`)
  },

  async activate({ addon, runMigrations }: AddonContext) {
    if (runMigrations) {
      await runMigrations()
    }
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Product Hub active`)
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Product Hub deactivated`)
  },
}
