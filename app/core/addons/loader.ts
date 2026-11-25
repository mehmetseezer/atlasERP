/**
 * Addon Loader
 *
 * Responsible for importing an addon's entry point (`addon.ts`)
 * and executing its lifecycle hooks in the correct order.
 */

import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AddonContext, AddonDescriptor, AddonLifecycle } from './types.ts'

/** An addon with its loaded lifecycle hooks */
export interface LoadedAddon {
  descriptor: AddonDescriptor
  lifecycle: AddonLifecycle
}

export class AddonLoader {
  private readonly loaded: LoadedAddon[] = []

  /**
   * Import the addon's entry point and call `register()`.
   */
  async loadAndRegister(descriptor: AddonDescriptor): Promise<LoadedAddon> {
    const lifecycle = await this.importEntryPoint(descriptor)
    const ctx = this.createContext(descriptor)
    const loaded: LoadedAddon = { descriptor, lifecycle }

    if (lifecycle.register) {
      await lifecycle.register(ctx)
    }

    this.loaded.push(loaded)
    return loaded
  }

  /**
   * Call `boot()` on a previously loaded addon.
   */
  async boot(loaded: LoadedAddon): Promise<void> {
    if (loaded.lifecycle.boot) {
      await loaded.lifecycle.boot(this.createContext(loaded.descriptor))
    }
  }

  /**
   * Call `ready()` on a previously loaded addon.
   */
  async ready(loaded: LoadedAddon): Promise<void> {
    if (loaded.lifecycle.ready) {
      await loaded.lifecycle.ready(this.createContext(loaded.descriptor))
    }
  }

  /**
   * Call `activate()` hook when an addon is enabled.
   */
  async activate(
    descriptor: AddonDescriptor,
    runMigrations?: () => Promise<string[]>
  ): Promise<void> {
    const lifecycle = await this.importEntryPoint(descriptor)
    if (lifecycle.activate) {
      const ctx = this.createContext(descriptor)
      if (runMigrations) {
        ctx.runMigrations = runMigrations
      }
      await lifecycle.activate(ctx)
    }
  }

  /**
   * Call `deactivate()` hook when an addon is disabled.
   */
  async deactivate(descriptor: AddonDescriptor): Promise<void> {
    const lifecycle = await this.importEntryPoint(descriptor)
    if (lifecycle.deactivate) {
      await lifecycle.deactivate(this.createContext(descriptor))
    }
  }

  /**
   * Call `shutdown()` on all loaded addons in reverse order.
   */
  async shutdownAll(): Promise<void> {
    for (const loaded of [...this.loaded].reverse()) {
      if (loaded.lifecycle.shutdown) {
        await loaded.lifecycle.shutdown(this.createContext(loaded.descriptor))
      }
    }
  }

  /** Get all loaded addons */
  getLoaded(): LoadedAddon[] {
    return [...this.loaded]
  }

  private createContext(descriptor: AddonDescriptor): AddonContext {
    return { addon: descriptor }
  }

  private async importEntryPoint(descriptor: AddonDescriptor): Promise<AddonLifecycle> {
    const entryPath = path.join(descriptor.path, 'addon.ts')

    try {
      const module = await import(pathToFileURL(entryPath).href)
      return (module.default ?? module) as AddonLifecycle
    } catch (error) {
      throw new Error(`[addons] Failed to load entry point for "${descriptor.manifest.slug}"`, {
        cause: error,
      })
    }
  }
}
