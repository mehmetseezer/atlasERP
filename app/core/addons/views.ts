/**
 * Addon View Manager
 *
 * Registers addon view directories as named Edge.js disks,
 * enabling cross-disk template resolution.
 *
 * Convention:
 *   - Each addon's `views/` directory is mounted as a disk named after its slug
 *   - The main `resources/views/` directory is also mounted as `atlas` disk
 *     for explicit cross-disk layout references from addon templates
 *   - Addon templates reference the main layout via `@layout('atlas::components/layout')`
 */

import edge from 'edge.js'
import fs from 'node:fs'
import path from 'node:path'
import type { AddonDescriptor } from './types.ts'

export class AddonViewManager {
  private registered = false

  /**
   * Mount the main views directory as the `atlas` disk.
   * This allows addon templates to reference main layouts explicitly.
   */
  mountCoreDisk(viewsPath: string): void {
    if (this.registered) return

    edge.mount('atlas', viewsPath)
    this.registered = true
  }

  /**
   * Mount an addon's `views/` directory as a named Edge disk.
   * Skips silently if the addon has no views directory.
   */
  mountAddonDisk(addon: AddonDescriptor): void {
    const viewsPath = path.join(addon.path, 'views')

    if (!fs.existsSync(viewsPath)) return

    try {
      edge.mount(addon.manifest.slug, viewsPath)
    } catch (error) {
      console.warn(
        `[addons] Failed to mount views for "${addon.manifest.slug}":`,
        error
      )
    }
  }

  /**
   * Share global data with all Edge templates.
   * Used to inject menu tree, addon list, etc.
   */
  shareGlobal(key: string, value: unknown): void {
    edge.global(key, value)
  }
}
