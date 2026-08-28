/**
 * Addon Registry
 *
 * In-memory store of successfully loaded addons. Provides lookup
 * methods for querying addon state at runtime.
 */

import type { AddonDescriptor } from './types.ts'

export class AddonRegistry {
  private readonly store = new Map<string, AddonDescriptor>()

  /** Register a loaded addon. Throws on duplicate slug. */
  register(descriptor: AddonDescriptor): void {
    const { slug } = descriptor.manifest

    if (this.store.has(slug)) {
      throw new Error(`[addons] Addon "${slug}" is already registered`)
    }

    this.store.set(slug, descriptor)
  }

  /** Unregister an addon by slug. */
  unregister(slug: string): void {
    this.store.delete(slug)
  }

  /** Clear all registered addons. */
  clear(): void {
    this.store.clear()
  }

  /** Get a specific addon by slug. Throws if not found. */
  get(slug: string): AddonDescriptor {
    const descriptor = this.store.get(slug)
    if (!descriptor) {
      throw new Error(`[addons] Addon "${slug}" is not registered`)
    }
    return descriptor
  }

  /** Check whether an addon is registered. */
  has(slug: string): boolean {
    return this.store.has(slug)
  }

  /** Return all registered addons. */
  all(): AddonDescriptor[] {
    return [...this.store.values()]
  }

  /** Return only addons marked as `application: true`. */
  applications(): AddonDescriptor[] {
    return this.all().filter((d) => d.manifest.application)
  }

  /** Return the count of registered addons. */
  get size(): number {
    return this.store.size
  }
}
