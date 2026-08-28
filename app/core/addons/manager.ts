/**
 * Addon Manager
 *
 * Central orchestrator for the Atlas addon system.
 * Coordinates the full addon boot pipeline:
 *
 *   1. SCAN      — Discover addons on disk
 *   2. VALIDATE  — Verify manifest integrity
 *   3. RESOLVE   — Topological sort by dependencies
 *   4. REGISTER  — Import entry points, call register() hooks
 *   5. MOUNT     — Register views, menus, settings, routes
 *   6. BOOT      — Call boot() hooks
 *   7. READY     — Call ready() hooks, share globals
 */

import type { AddonDescriptor } from './types.ts'
import { AddonScanner } from './scanner.ts'
import { AddonValidator } from './validator.ts'
import { AddonResolver } from './resolver.ts'
import { AddonRegistry } from './registry.ts'
import { AddonLoader, type LoadedAddon } from './loader.ts'
import { AddonRouteLoader } from './router.ts'
import { AddonViewManager } from './views.ts'
import { MenuAggregator } from './menu.ts'
import { SettingsAggregator } from './settings.ts'
import { EventBus } from './hooks.ts'

export class AddonManager {
  readonly registry = new AddonRegistry()
  readonly events = new EventBus()
  readonly menus = new MenuAggregator()
  readonly settings = new SettingsAggregator()

  private readonly scanner: AddonScanner
  private readonly validator = new AddonValidator()
  private readonly resolver = new AddonResolver()
  private readonly loader = new AddonLoader()
  private readonly routeLoader = new AddonRouteLoader()
  private readonly viewManager = new AddonViewManager()

  private allDescriptors: AddonDescriptor[] = []

  constructor(
    addonsPath: string,
    private readonly viewsPath: string
  ) {
    this.scanner = new AddonScanner(addonsPath)
  }

  /**
   * Execute the full boot pipeline.
   */
  async boot(): Promise<void> {
    console.log('[atlas] ⚡ Addon system starting...')

    // ── Phase 1: Discovery ──────────────────────────────────────────────
    this.allDescriptors = await this.scanner.scan()
    console.log(`[atlas] 📦 Discovered ${this.allDescriptors.length} addon(s)`)

    // ── Phase 2: Validation ─────────────────────────────────────────────
    this.validator.validateAll(
      this.allDescriptors.map((d) => d.manifest)
    )

    // ── Phase 3: Dependency Resolution ──────────────────────────────────
    const resolved = this.resolver.resolve(this.allDescriptors)
    console.log(`[atlas] 🔗 Load order: ${resolved.map((d) => d.manifest.slug).join(' → ')}`)

    // ── Phase 4: Register ───────────────────────────────────────────────
    const loadedAddons: LoadedAddon[] = []

    for (const descriptor of resolved) {
      const loaded = await this.loader.loadAndRegister(descriptor)
      loadedAddons.push(loaded)
      await this.events.emit('addon:registered', descriptor)
    }

    // ── Phase 5: Mount (views, menus, settings, routes) ─────────────────
    this.viewManager.mountCoreDisk(this.viewsPath)

    for (const loaded of loadedAddons) {
      const descriptor = loaded.descriptor

      // Mount Edge view disk
      this.viewManager.mountAddonDisk(descriptor)

      // Load menu definitions
      await this.menus.loadFromAddon(descriptor)

      // Load settings definitions
      await this.settings.loadFromAddon(descriptor)

      // Queue route definitions (registered later in preload phase)
      this.routeLoader.queueRoutes(descriptor)

      // Register in the addon registry
      this.registry.register(descriptor)
    }

    // ── Phase 6: Boot ───────────────────────────────────────────────────
    for (const loaded of loadedAddons) {
      await this.loader.boot(loaded)
      await this.events.emit('addon:booted', loaded.descriptor)
    }

    // ── Phase 7: Ready ──────────────────────────────────────────────────
    for (const loaded of loadedAddons) {
      await this.loader.ready(loaded)
      await this.events.emit('addon:ready', loaded.descriptor)
    }

    // ── Share globals with Edge ─────────────────────────────────────────
    this.viewManager.shareGlobal('sidebarMenus', this.menus.getTree())
    this.viewManager.shareGlobal('settingsGrouped', this.settings.getGrouped())
    this.viewManager.shareGlobal('allSettings', this.settings.getAll())
    this.viewManager.shareGlobal('activeAddons', this.registry.all())
    this.viewManager.shareGlobal('allAddons', this.allDescriptors)

    console.log(
      `[atlas] ✅ ${this.registry.size} addon(s) loaded successfully`
    )
  }

  /**
   * Register all queued addon routes with the AdonisJS router.
   * Must be called during preload phase (start/addons.ts).
   */
  async registerRoutes(): Promise<void> {
    await this.routeLoader.registerAll()
    console.log('[atlas] 🛤️  Addon routes registered')
  }

  /**
   * Gracefully shut down all addons in reverse order.
   */
  async shutdown(): Promise<void> {
    console.log('[atlas] 🛑 Shutting down addons...')
    await this.loader.shutdownAll()
    this.events.clear()
  }

  /**
   * Get all discovered addons (including inactive).
   */
  getAllDescriptors(): AddonDescriptor[] {
    return [...this.allDescriptors]
  }
}
