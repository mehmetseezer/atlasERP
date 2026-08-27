/**
 * Addon Route Loader
 *
 * Imports and registers route definition files from each addon.
 * Routes are wrapped in an AdonisJS route group with:
 *   - URL prefix based on addon slug (or custom routePrefix)
 *   - Auth middleware applied automatically
 *
 * IMPORTANT: Route registration must happen during the preload phase
 * (after providers boot), not during provider boot itself.
 */

import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { AddonDescriptor } from './types.ts'

export class AddonRouteLoader {
  private readonly pending: Array<{ addon: AddonDescriptor; file: string }> = []

  /**
   * Queue route files from an addon for later registration.
   * Called during provider boot.
   */
  queueRoutes(addon: AddonDescriptor): void {
    const routeFiles = addon.manifest.routes ?? []

    for (const file of routeFiles) {
      const routePath = path.join(addon.path, file)

      if (!fs.existsSync(routePath)) {
        console.warn(
          `[addons] Route file "${file}" not found for addon "${addon.manifest.slug}"`
        )
        continue
      }

      this.pending.push({ addon, file })
    }
  }

  /**
   * Actually register all queued routes with the AdonisJS router.
   * Must be called during preload phase when router is available.
   */
  async registerAll(): Promise<void> {
    // Lazy-import router only when actually registering (preload phase)
    const { default: router } = await import('@adonisjs/core/services/router')

    for (const { addon, file } of this.pending) {
      try {
        const routePath = path.join(addon.path, file)
        const routeModule = await import(pathToFileURL(routePath).href)
        const registrar = routeModule.default

        if (typeof registrar !== 'function') {
          console.warn(
            `[addons] Route file "${file}" in addon "${addon.manifest.slug}" must export a default function`
          )
          continue
        }

        const prefix = this.resolvePrefix(addon)

        const group = router.group(() => {
          registrar()
        })

        if (prefix) {
          group.prefix(`/${prefix}`)
        }

        // All addon routes require authentication
        group.use([() => import('#middleware/auth_middleware')])
      } catch (error) {
        console.error(
          `[addons] Failed to load routes from "${file}" for addon "${addon.manifest.slug}":`,
          error
        )
      }
    }

    this.pending.length = 0
  }

  /**
   * Determine the URL prefix for this addon's routes.
   */
  private resolvePrefix(addon: AddonDescriptor): string {
    return addon.manifest.routePrefix ?? addon.manifest.slug
  }
}
