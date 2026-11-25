/**
 * Permission Aggregator
 *
 * Collects permission definitions from all active addons and registers them
 * into a centralized registry. Enables granular, addon-driven RBAC/ACL without
 * modifying Core authorization tables.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, PermissionDefinition } from './types.ts'

export class PermissionAggregator {
  private readonly permissions = new Map<string, PermissionDefinition>()

  /**
   * Clear all registered permissions.
   */
  clear(): void {
    this.permissions.clear()
  }

  /**
   * Load permission definitions from an addon's permission files.
   * Each file is expected to export a JSON array of PermissionDefinition objects.
   */
  async loadFromAddon(addon: AddonDescriptor): Promise<void> {
    const permissionFiles = addon.manifest.permissions ?? []

    for (const file of permissionFiles) {
      const filePath = path.join(addon.path, file)

      try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const parsed = JSON.parse(raw)
        const items = (
          Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
        ) as PermissionDefinition[]

        for (const item of items) {
          item.addonSlug = addon.manifest.slug
          item.category = item.category || addon.manifest.name
          this.permissions.set(item.key, item)
        }
      } catch (error) {
        console.warn(
          `[addons] Failed to load permission file "${file}" from addon "${addon.manifest.slug}":`,
          error
        )
      }
    }
  }

  /**
   * Get all registered permissions as an array.
   */
  getAll(): PermissionDefinition[] {
    return Array.from(this.permissions.values())
  }

  /**
   * Get permissions grouped by category (e.g. "Satış", "Stok", "Muhasebe").
   */
  getGrouped(): Record<string, PermissionDefinition[]> {
    const grouped: Record<string, PermissionDefinition[]> = {}

    for (const perm of this.permissions.values()) {
      const category = perm.category || 'Genel'
      if (!grouped[category]) {
        grouped[category] = []
      }
      grouped[category].push(perm)
    }

    return grouped
  }

  /**
   * Check if a specific permission key is registered in the system.
   */
  has(permissionKey: string): boolean {
    return this.permissions.has(permissionKey)
  }

  /**
   * Get a specific permission definition.
   */
  get(permissionKey: string): PermissionDefinition | undefined {
    return this.permissions.get(permissionKey)
  }
}
