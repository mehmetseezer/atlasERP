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

import fs from 'node:fs/promises'
import path from 'node:path'
import db from '@adonisjs/lucid/services/db'
import { MigrationRunner } from '@adonisjs/lucid/migration'
import app from '@adonisjs/core/services/app'

import type { AddonDescriptor } from './types.ts'
import { AddonScanner } from './scanner.ts'
import { AddonValidator } from './validator.ts'
import { AddonResolver } from './resolver.ts'
import { AddonRegistry } from './registry.ts'
import { AddonLoader, type LoadedAddon } from './loader.ts'
import { AddonRouteLoader } from './router.ts'
import { AddonViewManager } from './views.ts'
import { MenuAggregator } from './menu.ts'
import { buildPaginationUrl, getPaginationPages } from '../utils/pagination.ts'
import { buildExportUrl } from '../utils/export.ts'
import { resolveIcon } from '../utils/icon_resolver.ts'
import {
  resolveActiveModule,
  resolveModuleColor,
  resolveQuickCreateRoute,
  resolvePageTitle,
  flattenMenusForSearch,
} from '../navigation/navigation_helper.ts'
import { SettingsAggregator } from './settings.ts'
import { PermissionAggregator } from './permissions.ts'
import { ScheduleAggregator } from './scheduler.ts'
import { EventBus } from './hooks.ts'
import { licenseManager } from '../license/license_manager.ts'
import type { LicensePlan } from '../license/types.ts'
import { outboxRunner } from '../events/outbox/outbox_runner.ts'

export interface RouteAllowedCheckResult {
  allowed: boolean
  addon?: AddonDescriptor
  reason?: 'inactive' | 'unlicensed'
  requiredPlan?: LicensePlan
}

export class AddonManager {
  readonly registry = new AddonRegistry()
  readonly events = new EventBus()
  readonly menus = new MenuAggregator()
  readonly settings = new SettingsAggregator()
  readonly permissions = new PermissionAggregator()
  readonly schedules = new ScheduleAggregator()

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
    this.validator.validateAll(this.allDescriptors.map((d) => d.manifest))

    // ── Phase 3: Dependency Resolution (Resolves all discovered addons) ─
    const resolved = this.resolver.resolve(this.allDescriptors, false)
    console.log(`[atlas] 🔗 Load order: ${resolved.map((d) => d.manifest.slug).join(' → ')}`)

    // ── Phase 4: Register ───────────────────────────────────────────────
    const loadedAddons: LoadedAddon[] = []

    for (const descriptor of resolved) {
      const loaded = await this.loader.loadAndRegister(descriptor)
      loadedAddons.push(loaded)
      await this.events.emit('addon:registered', descriptor)
    }

    // ── Phase 5: Mount (views, menus, settings, permissions, schedules, routes) ─
    this.viewManager.mountCoreDisk(this.viewsPath)

    for (const loaded of loadedAddons) {
      const descriptor = loaded.descriptor

      // Mount Edge view disk for all discovered addons
      this.viewManager.mountAddonDisk(descriptor)

      // Queue route definitions for all discovered addons (guarded at runtime by AddonGuardMiddleware)
      this.routeLoader.queueRoutes(descriptor)

      // Only active addons populate menus, settings, permissions, schedules and registry
      if (descriptor.manifest.active) {
        await this.menus.loadFromAddon(descriptor)
        await this.settings.loadFromAddon(descriptor)
        await this.permissions.loadFromAddon(descriptor)
        await this.schedules.loadFromAddon(descriptor)
        this.registry.register(descriptor)
      }
    }

    // ── Phase 6: Boot (only active addons) ──────────────────────────────
    for (const loaded of loadedAddons) {
      if (loaded.descriptor.manifest.active) {
        await this.loader.boot(loaded)
        await this.events.emit('addon:booted', loaded.descriptor)
      }
    }

    // ── Phase 7: Ready (only active addons) ─────────────────────────────
    for (const loaded of loadedAddons) {
      if (loaded.descriptor.manifest.active) {
        await this.loader.ready(loaded)
        await this.events.emit('addon:ready', loaded.descriptor)
      }
    }

    // ── Share globals with Edge ─────────────────────────────────────────
    this.shareGlobals()

    // Start background workers only in web server environment (not in test/CLI runs)
    if (app.getEnvironment() === 'web') {
      outboxRunner.start({ intervalMs: 5000, batchSize: 50 })
      this.schedules.startRunner(60_000)
    }

    console.log(`[atlas] ✅ ${this.registry.size} addon(s) active & loaded`)
  }

  /**
   * Share all dynamic addon globals with Edge
   */
  private shareGlobals(): void {
    this.viewManager.shareGlobal('sidebarMenus', this.menus.getTree())
    this.viewManager.shareGlobal('settingsGrouped', this.settings.getGrouped())
    this.viewManager.shareGlobal('allSettings', this.settings.getAll())
    this.viewManager.shareGlobal('permissionsGrouped', this.permissions.getGrouped())
    this.viewManager.shareGlobal('allPermissions', this.permissions.getAll())
    this.viewManager.shareGlobal('allSchedules', this.schedules.getAll())
    this.viewManager.shareGlobal('activeAddons', this.registry.all())
    this.viewManager.shareGlobal('allAddons', this.allDescriptors)
    this.viewManager.shareGlobal('addonGlobalWidgets', this.collectGlobalWidgets())
    this.viewManager.shareGlobal('addonAssets', this.collectAddonAssets())
    this.viewManager.shareGlobal('activeLicense', licenseManager.getLicense())
    this.viewManager.shareGlobal('licenseManager', licenseManager)
    this.viewManager.shareGlobal('paginationUrl', buildPaginationUrl)
    this.viewManager.shareGlobal('paginationPages', getPaginationPages)
    this.viewManager.shareGlobal('exportUrl', buildExportUrl)
    this.viewManager.shareGlobal('resolveActiveModule', resolveActiveModule)
    this.viewManager.shareGlobal('resolveModuleColor', resolveModuleColor)
    this.viewManager.shareGlobal('resolveQuickCreateRoute', resolveQuickCreateRoute)
    this.viewManager.shareGlobal('resolvePageTitle', resolvePageTitle)
    this.viewManager.shareGlobal('flattenMenusForSearch', flattenMenusForSearch)
    this.viewManager.shareGlobal('resolveIcon', resolveIcon)
  }

  /**
   * Rebuild in-memory menus, settings, permissions, schedules and registry after activation / deactivation
   */
  async refreshActiveAddons(): Promise<void> {
    this.registry.clear()
    this.menus.clear()
    this.settings.clear()
    this.permissions.clear()
    this.schedules.clear()

    const activeDescriptors = this.allDescriptors.filter((d) => d.manifest.active)

    for (const descriptor of activeDescriptors) {
      this.registry.register(descriptor)
      await this.menus.loadFromAddon(descriptor)
      await this.settings.loadFromAddon(descriptor)
      await this.permissions.loadFromAddon(descriptor)
      await this.schedules.loadFromAddon(descriptor)
    }

    this.shareGlobals()
  }

  /**
   * Collect global Edge widget partials declared by active addons.
   */
  private collectGlobalWidgets(): string[] {
    const widgets: string[] = []
    for (const addon of this.registry.all()) {
      for (const w of addon.manifest.globalWidgets ?? []) {
        if (w && !widgets.includes(w)) widgets.push(w)
      }
    }
    return widgets
  }

  /**
   * Collect self-contained CSS/JS asset URLs declared by active addons.
   */
  private collectAddonAssets(): { styles: string[]; scripts: string[] } {
    const styles: string[] = []
    const scripts: string[] = []
    for (const addon of this.registry.all()) {
      const slug = addon.manifest.slug
      const version = encodeURIComponent(addon.manifest.version || '1.0.0')
      for (const style of addon.manifest.assets?.styles ?? []) {
        const clean = style.replace(/^\/+/, '').replace(/^assets\//, '')
        styles.push(`/addon-assets/${slug}/${clean}?v=${version}`)
      }
      for (const script of addon.manifest.assets?.scripts ?? []) {
        const clean = script.replace(/^\/+/, '').replace(/^assets\//, '')
        scripts.push(`/addon-assets/${slug}/${clean}?v=${version}`)
      }
    }
    return { styles, scripts }
  }

  /**
   * Check whether a specific addon is currently active
   */
  isAddonActive(slug: string): boolean {
    const descriptor = this.allDescriptors.find((d) => d.manifest.slug === slug)
    return !!descriptor?.manifest.active
  }

  /**
   * 🔗 Belirtilen modüle bağımlı olan ve şu anda aktif durumda bulunan diğer modülleri döner
   */
  getActiveDependents(slug: string): AddonDescriptor[] {
    return this.allDescriptors.filter((d) => {
      if (!d.manifest.active || d.manifest.slug === slug) return false
      const deps = Object.keys(d.manifest.depends ?? {})
      return deps.includes(slug)
    })
  }

  /**
   * Check whether a requested URL route belongs to an active and licensed addon
   */
  isRouteAllowed(urlPath: string): RouteAllowedCheckResult {
    for (const descriptor of this.allDescriptors) {
      if (descriptor.manifest.slug === 'base') continue

      const prefix =
        descriptor.manifest.routePrefix !== undefined
          ? descriptor.manifest.routePrefix
          : `/${descriptor.manifest.slug}`

      if (prefix && (urlPath === prefix || urlPath.startsWith(`${prefix}/`))) {
        // 1. Check license entitlement
        if (!licenseManager.isAddonAllowed(descriptor.manifest.slug)) {
          return {
            allowed: false,
            addon: descriptor,
            reason: 'unlicensed',
            requiredPlan: licenseManager.getRequiredPlanForAddon(descriptor.manifest.slug),
          }
        }

        // 2. Check active flag
        if (!descriptor.manifest.active) {
          return { allowed: false, addon: descriptor, reason: 'inactive' }
        }
      }
    }
    return { allowed: true }
  }

  /**
   * Run migrations for a specific addon automatically upon activation.
   */
  async runMigrationsForAddon(descriptor: AddonDescriptor): Promise<string[]> {
    const migrationsPath = path.join(descriptor.path, 'migrations')
    try {
      const stats = await fs.stat(migrationsPath)
      if (stats.isDirectory()) {
        console.log(`[atlas:${descriptor.manifest.slug}] 📦 Migrasyonlar çalıştırılıyor...`)
        const runner = new MigrationRunner(db, app, {
          direction: 'up',
          connectionName: 'sqlite',
        })
        await runner.run()
        const migratedList = Object.keys(runner.migratedFiles)
        console.log(
          `[atlas:${descriptor.manifest.slug}] ✓ ${migratedList.length} adet migrasyon dosyası işlendi.`
        )
        return migratedList
      }
    } catch {
      // Migrations folder does not exist for this addon
    }
    return []
  }

  /**
   * Activate an addon:
   * 1. Call activate(ctx) lifecycle hook on addon.ts (provides ctx.runMigrations helper)
   * 2. Boot and ready hooks
   * 3. Update manifest.json on disk to active: true
   * 4. Refresh menus, settings, and registry
   * 5. Emit event
   */
  async activateAddon(
    slug: string
  ): Promise<{ success: boolean; message: string; migrations: string[] }> {
    const descriptor = this.allDescriptors.find((d) => d.manifest.slug === slug)
    if (!descriptor) {
      return { success: false, message: `"${slug}" modülü bulunamadı.`, migrations: [] }
    }

    try {
      let appliedMigrations: string[] = []

      // 1. Run addon lifecycle activate hook, passing runMigrations helper
      await this.loader.activate(descriptor, async () => {
        const migs = await this.runMigrationsForAddon(descriptor)
        appliedMigrations = migs
        return migs
      })

      // 2. Run boot and ready hooks
      const loaded = this.loader.getLoaded().find((l) => l.descriptor.manifest.slug === slug)
      if (loaded) {
        await this.loader.boot(loaded)
        await this.loader.ready(loaded)
      }

      // 3. Update manifest.json on disk
      descriptor.manifest.active = true
      const manifestPath = path.join(descriptor.path, 'manifest.json')
      await fs.writeFile(manifestPath, JSON.stringify(descriptor.manifest, null, 2), 'utf-8')

      // 4. Rebuild in-memory menus and settings
      await this.refreshActiveAddons()

      // 5. Emit event
      await this.events.emit('addon:activated', descriptor)

      return {
        success: true,
        message: `${descriptor.manifest.name} modülü başarıyla aktif edildi.${appliedMigrations.length > 0 ? ` (${appliedMigrations.length} migrasyon uygulandı)` : ''}`,
        migrations: appliedMigrations,
      }
    } catch (error: unknown) {
      console.error(`[atlas:${slug}] Aktifleştirme hatası:`, error)
      const errorMsg = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        message: `Modül aktifleştirilirken hata oluştu: ${errorMsg}`,
        migrations: [],
      }
    }
  }

  /**
   * Deactivate an addon:
   * 1. Check if core addon (Base)
   * 2. Check if any active addon depends on this module (Prevents breaking dependent modules)
   * 3. Call deactivate() lifecycle hook on addon.ts
   * 4. Update manifest.json on disk to active: false
   * 5. Rebuild in-memory menus and settings
   * 6. Emit event
   */
  async deactivateAddon(slug: string): Promise<{ success: boolean; message: string }> {
    if (slug === 'base') {
      return { success: false, message: 'Çekirdek sistem modülü (Base) pasife alınamaz.' }
    }

    const descriptor = this.allDescriptors.find((d) => d.manifest.slug === slug)
    if (!descriptor) {
      return { success: false, message: `"${slug}" modülü bulunamadı.` }
    }

    // 🛑 Güvenlik Kontrolü: Bu modüle bağımlı aktif modüller var mı?
    const activeDependents = this.getActiveDependents(slug)
    if (activeDependents.length > 0) {
      const depNames = activeDependents
        .map((d) => `"${d.manifest.name}" (${d.manifest.slug})`)
        .join(', ')
      return {
        success: false,
        message: `"${descriptor.manifest.name}" modülü pasife alınamaz! Çünkü şu anda aktif olan ve bu modüle bağımlı çalışan modüller var: ${depNames}. Lütfen önce bu modülleri pasife alın.`,
      }
    }

    try {
      // 1. Run addon lifecycle deactivate hook
      await this.loader.deactivate(descriptor)

      // 2. Update manifest.json on disk
      descriptor.manifest.active = false
      const manifestPath = path.join(descriptor.path, 'manifest.json')
      await fs.writeFile(manifestPath, JSON.stringify(descriptor.manifest, null, 2), 'utf-8')

      // 3. Rebuild in-memory menus and settings (removes from sidebar & settings hub)
      await this.refreshActiveAddons()

      // 4. Emit event
      await this.events.emit('addon:deactivated', descriptor)

      return {
        success: true,
        message: `${descriptor.manifest.name} modülü başarıyla pasife alındı.`,
      }
    } catch (error: unknown) {
      console.error(`[atlas:${slug}] Pasifleştirme hatası:`, error)
      const errorMsg = error instanceof Error ? error.message : String(error)
      return { success: false, message: `Modül pasife alınırken hata oluştu: ${errorMsg}` }
    }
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
    outboxRunner.stop()
    this.schedules.stopRunner()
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
