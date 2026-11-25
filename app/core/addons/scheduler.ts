/**
 * Schedule Aggregator
 *
 * Collects background schedule/cron definitions from all active addons
 * and registers them into a centralized scheduler registry.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import type { AddonDescriptor, ScheduleDefinition } from './types.ts'

export type ScheduleHandler = () => Promise<unknown>

export interface ScheduleExecutionResult {
  executed: boolean
  hasHandler: boolean
  result?: unknown
  error?: string
}

export class ScheduleAggregator {
  private readonly schedules = new Map<string, ScheduleDefinition>()
  private readonly handlers = new Map<string, ScheduleHandler>()
  private readonly lastRunAt = new Map<string, number>()
  private timer: NodeJS.Timeout | null = null
  private running = false

  /**
   * Clear all registered schedules (preserves registered handlers).
   */
  clear(): void {
    this.schedules.clear()
  }

  /**
   * Register an executable async handler for a schedule key.
   */
  registerHandler(scheduleKey: string, handler: ScheduleHandler): void {
    this.handlers.set(scheduleKey, handler)
  }

  /**
   * Check whether a handler is registered for a schedule key.
   */
  hasHandler(scheduleKey: string): boolean {
    return this.handlers.has(scheduleKey)
  }

  /**
   * Execute a scheduled job by key if a handler is registered.
   */
  async execute(scheduleKey: string): Promise<ScheduleExecutionResult> {
    const handler = this.handlers.get(scheduleKey)
    if (!handler) {
      return { executed: false, hasHandler: false }
    }

    try {
      const result = await handler()
      this.lastRunAt.set(scheduleKey, Date.now())
      return { executed: true, hasHandler: true, result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      return { executed: false, hasHandler: true, error: message }
    }
  }

  /**
   * Start lightweight interval runner for active schedules with `intervalMinutes`.
   */
  startRunner(pollIntervalMs: number = 60_000): void {
    if (this.running) return
    this.running = true

    this.timer = setInterval(() => {
      const now = Date.now()
      for (const schedule of this.getActive()) {
        if (!schedule.intervalMinutes || !this.handlers.has(schedule.key)) continue
        const last = this.lastRunAt.get(schedule.key) ?? 0
        if (now - last >= schedule.intervalMinutes * 60_000) {
          this.execute(schedule.key).catch((err) => {
            console.error(`[atlas:scheduler] Failed to execute "${schedule.key}":`, err)
          })
        }
      }
    }, pollIntervalMs)

    if (typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  /**
   * Stop the background scheduler runner.
   */
  stopRunner(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.running = false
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
