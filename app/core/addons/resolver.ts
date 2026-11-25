/**
 * Addon Resolver
 *
 * Performs topological sort on addon descriptors based on their dependency
 * graph. Detects circular dependencies and missing dependencies early.
 * Respects the `sequence` field as a secondary sort within the same
 * dependency level.
 */

import type { AddonDescriptor } from './types.ts'

export class AddonResolver {
  /**
   * Resolve load order via topological sort.
   * By default resolves ALL discovered addons so views and routes can be mounted.
   * Throws on circular or missing dependencies.
   */
  resolve(descriptors: AddonDescriptor[], onlyActive = false): AddonDescriptor[] {
    const addonMap = new Map(descriptors.map((d) => [d.manifest.slug, d]))

    const resolved: AddonDescriptor[] = []
    const visiting = new Set<string>()
    const visited = new Set<string>()

    const visit = (slug: string, trail: string[] = []) => {
      if (visited.has(slug)) return

      if (visiting.has(slug)) {
        const cycle = [...trail, slug].join(' → ')
        throw new Error(`[addons] Circular dependency detected: ${cycle}`)
      }

      const descriptor = addonMap.get(slug)
      if (!descriptor) {
        throw new Error(
          `[addons] Missing dependency "${slug}" (required by "${trail.at(-1) ?? 'root'}")`
        )
      }

      visiting.add(slug)

      const deps = Object.keys(descriptor.manifest.depends ?? {})
      for (const dep of deps) {
        visit(dep, [...trail, slug])
      }

      visiting.delete(slug)
      visited.add(slug)
      resolved.push(descriptor)
    }

    // Sort by sequence before resolving for deterministic order
    const list = onlyActive ? descriptors.filter((d) => d.manifest.active) : descriptors
    const sorted = [...list].sort(
      (a, b) => (a.manifest.sequence ?? 100) - (b.manifest.sequence ?? 100)
    )

    for (const descriptor of sorted) {
      visit(descriptor.manifest.slug)
    }

    return resolved
  }
}
