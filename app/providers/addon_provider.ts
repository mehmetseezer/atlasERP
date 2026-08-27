/**
 * Addon Service Provider
 *
 * Integrates the Atlas addon system into the AdonisJS application lifecycle.
 *
 *   register() — Binds AddonManager as a singleton in the IoC container
 *   boot()     — Discovers, validates, resolves, and loads all addons
 *   ready()    — Registers addon routes (router is available at this point)
 *   shutdown() — Gracefully tears down all addons in reverse order
 */

import type { ApplicationService } from '@adonisjs/core/types'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AddonManager } from '../core/addons/manager.ts'

export default class AddonProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    this.app.container.singleton('addon.manager', () => {
      const appRoot = fileURLToPath(this.app.appRoot)
      const addonsPath = path.join(appRoot, 'addons')
      const viewsPath = path.join(appRoot, 'resources', 'views')

      return new AddonManager(addonsPath, viewsPath)
    })
  }

  async boot() {
    const manager = await this.app.container.make('addon.manager')
    await manager.boot()
  }

  /**
   * Called after all preloads have been imported.
   * At this point the AdonisJS router service is fully available,
   * so we can safely register addon routes.
   */
  async ready() {
    const manager = await this.app.container.make('addon.manager')
    await manager.registerRoutes()
  }

  async shutdown() {
    const manager = await this.app.container.make('addon.manager')
    await manager.shutdown()
  }
}