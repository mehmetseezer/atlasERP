/**
 * Schedule Aggregator
 *
 * Collects background schedule/cron definitions from all active addons
 * and registers them into a centralized scheduler registry.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, ScheduleDefinition } from './types.ts'

export class ScheduleAggregator {
  private readonly schedules = new Map<string, ScheduleDefinition>()

  /**
   * Clear all registered schedules.
   */
  clear(): void {
    this.schedules.clear()
  }

  /**
   * Load schedule definitions from an addon's schedule files.
   * Each file is expected to export a JSON array of ScheduleDefinition objects.
   */
  async loadFromAddon(addon: AddonDescriptor): Promise<void> {
    const scheduleFiles = addon.manifest.schedules ?? []

    for (const file of scheduleFiles) {
      const filePath = path.join(addon.path, file)

      try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const parsed = JSON.parse(raw)
        const items = (
          Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
        ) as ScheduleDefinition[]

        for (const item of items) {
          item.addonSlug = addon.manifest.slug
          item.enabled = item.enabled !== false
          this.schedules.set(item.key, item)
        }
      } catch (error) {
        console.warn(
          `[addons] Failed to load schedule file "${file}" from addon "${addon.manifest.slug}":`,
          error
        )
      }
    }
  }

  /**
   * Get all registered schedules as an array.
   */
  getAll(): ScheduleDefinition[] {
    return Array.from(this.schedules.values())
  }

  /**
   * Get all active (enabled) schedules.
   */
  getActive(): ScheduleDefinition[] {
    return this.getAll().filter((s) => s.enabled)
  }

  /**
   * Check if a specific schedule key exists.
   */
  has(scheduleKey: string): boolean {
    return this.schedules.has(scheduleKey)
  }

  /**
   * Get a specific schedule definition.
   */
  get(scheduleKey: string): ScheduleDefinition | undefined {
    return this.schedules.get(scheduleKey)
  }
}
