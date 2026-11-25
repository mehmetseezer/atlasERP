/**
 * Container Bindings
 *
 * Declares the `addon.manager` binding in the AdonisJS IoC container
 * so it can be resolved anywhere via `app.container.make('addon.manager')`.
 */

import type { AddonManager } from './manager.ts'

declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    'addon.manager': AddonManager
  }
}
