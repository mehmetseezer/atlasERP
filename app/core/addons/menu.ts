/**
 * Menu Aggregator
 *
 * Collects menu definitions from all active addons and merges them
 * into a single hierarchical menu tree. Menus are sorted by sequence
 * and tagged with their owning addon slug.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, MenuItem } from './types.ts'

export class MenuAggregator {
  private readonly items: MenuItem[] = []

  /**
   * Clear all cached menu items.
   */
  clear(): void {
    this.items.length = 0
  }

  /**
   * Load menu definitions from an addon's menu files.
   * Each file is expected to export a JSON array of MenuItem objects.
   */
  async loadFromAddon(addon: AddonDescriptor): Promise<void> {
    const menuFiles = addon.manifest.menus ?? []

    for (const file of menuFiles) {
      const filePath = path.join(addon.path, file)

      try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const parsed = JSON.parse(raw)
        const items = (Array.isArray(parsed) ? parsed : (parsed ? [parsed] : [])) as MenuItem[]

        for (const item of items) {
          this.tagItem(item, addon.manifest.slug)
          this.items.push(item)
        }
      } catch (error) {
        console.warn(
          `[addons] Failed to load menu file "${file}" from addon "${addon.manifest.slug}":`,
          error
        )
      }
    }
  }

  /**
   * Get the fully merged and sorted menu tree.
   */
  getTree(): MenuItem[] {
    return this.sortItems([...this.items])
  }

  /**
   * Recursively tag menu items with their addon slug and apply defaults.
   */
  private tagItem(item: MenuItem, slug: string): void {
    item.addonSlug = slug
    item.sequence = item.sequence ?? 100

    if (item.children) {
      for (const child of item.children) {
        this.tagItem(child, slug)
      }
    }
  }

  /**
   * Sort menu items by sequence, recursively.
   */
  private sortItems(items: MenuItem[]): MenuItem[] {
    items.sort((a, b) => a.sequence - b.sequence)

    for (const item of items) {
      if (item.children?.length) {
        item.children = this.sortItems(item.children)
      }
    }

    return items
  }
}
