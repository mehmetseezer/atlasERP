/**
 * Settings Aggregator
 *
 * Collects configuration and settings definitions from all active addons
 * and aggregates them into grouped domain sections for the Central Settings Hub.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, SettingDefinition } from './types.ts'

export class SettingsAggregator {
  private readonly items: SettingDefinition[] = []

  /**
   * Clear all cached settings items.
   */
  clear(): void {
    this.items.length = 0
  }

  /**
   * Load settings definitions from an addon's settings files.
   * Each file is expected to export a JSON array of SettingDefinition objects.
   */
  async loadFromAddon(addon: AddonDescriptor): Promise<void> {
    const settingFiles = addon.manifest.settings ?? []

    for (const file of settingFiles) {
      const filePath = path.join(addon.path, file)

      try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const parsed = JSON.parse(raw)
        const items = (
          Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
        ) as SettingDefinition[]

        for (const item of items) {
          item.addonSlug = addon.manifest.slug
          item.sequence = item.sequence ?? 100
          this.items.push(item)
        }
      } catch (error) {
        console.warn(
          `[addons] Failed to load settings file "${file}" from addon "${addon.manifest.slug}":`,
          error
        )
      }
    }
  }

  /**
   * Get all registered settings sorted by sequence.
   */
  getAll(): SettingDefinition[] {
    return [...this.items].sort((a, b) => (a.sequence ?? 100) - (b.sequence ?? 100))
  }

  /**
   * Get all settings grouped by their category / group name.
   */
  getGrouped(): Record<string, SettingDefinition[]> {
    const sorted = this.getAll()
    const groups: Record<string, SettingDefinition[]> = {}

    for (const item of sorted) {
      const groupName = item.group || 'Genel'
      if (!groups[groupName]) {
        groups[groupName] = []
      }
      groups[groupName].push(item)
    }

    return groups
  }
}
