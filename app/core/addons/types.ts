/**
 * Atlas Addon System — Type Definitions
 *
 * Central type declarations for the modular addon architecture.
 * Inspired by Odoo's module system, adapted for AdonisJS 7.
 */

// ─── Manifest ────────────────────────────────────────────────────────────────

/** Structure of an addon's `manifest.json` file */
export interface AddonManifest {
  /** Human-readable display name */
  name: string

  /** Unique technical identifier (kebab-case) */
  slug: string

  /** Semantic version string */
  version: string

  /** Short description of the addon's purpose */
  description?: string

  /** Author name or organization */
  author?: string

  /** License identifier (e.g. MIT, LGPL-3.0) */
  license?: string

  /** Emoji or icon class for UI display */
  icon?: string

  /** Hex color for UI theming */
  color?: string

  /** Grouping category (e.g. "Sales", "Inventory") */
  category?: string

  /** Sort order — lower values load first */
  sequence?: number

  /** Whether the addon should be loaded at boot */
  active: boolean

  /** Whether the addon can be installed by users */
  installable: boolean

  /** Whether it appears as a standalone application in the UI */
  application: boolean

  /**
   * URL prefix for this addon's routes.
   * Defaults to the slug if omitted.
   * Set to `""` for root-level routes (e.g. dashboard).
   */
  routePrefix?: string

  /** Optional additional URL prefixes that belong to this addon (e.g. ["/accounting"]) */
  routeAliases?: string[]

  /** Default quick-create URL for this addon (e.g. "/sales/create") */
  quickCreateRoute?: string

  /** Optional sub-path specific quick-create overrides (longest prefix wins) */
  quickCreateRoutes?: Array<{ prefix: string; route: string }>

  /** Dependency map: `{ slug: semverRange }` */
  depends?: Record<string, string>

  /** Route definition files relative to addon root */
  routes?: string[]

  /** Menu definition files relative to addon root */
  menus?: string[]

  /** Settings definition files relative to addon root */
  settings?: string[]

  /** Permission definition files relative to addon root */
  permissions?: string[]

  /** Schedule/Cron definition files relative to addon root */
  schedules?: string[]

  /** Custom CLI command files relative to addon root */
  commands?: string[]

  /** Frontend asset bundles served from addons/<slug>/assets */
  assets?: {
    styles?: string[]
    scripts?: string[]
  }

  /** Optional Edge view partials rendered globally in the app shell when active */
  globalWidgets?: string[]
}

// ─── Schedule / Cron System ──────────────────────────────────────────────────

/** A background cron/interval task registered by an addon */
export interface ScheduleDefinition {
  /** Unique schedule identifier (e.g. "base.tcmb_sync", "helpdesk.sla_check") */
  key: string

  /** Display title */
  name: string

  /** Description of what this scheduled job does */
  description?: string

  /** Standard 5-field cron expression (e.g. "0 15 * * 1-5") */
  cronExpression?: string

  /** Or fixed interval in minutes (e.g. 30) */
  intervalMinutes?: number

  /** Owning addon slug (set automatically) */
  addonSlug?: string

  /** Whether this scheduled task is currently enabled */
  enabled?: boolean
}

// ─── Permission System ───────────────────────────────────────────────────────

/** A granular permission registered by an addon */
export interface PermissionDefinition {
  /** Unique permission key (e.g. "sales.order.create", "stock.inventory.adjust") */
  key: string

  /** Human-readable display label */
  name: string

  /** Grouping category (e.g. "Satış", "Stok", "Muhasebe") */
  category: string

  /** Detailed description of what this permission allows */
  description?: string

  /** Owning addon slug (set automatically) */
  addonSlug?: string
}

// ─── Addon Descriptor ────────────────────────────────────────────────────────

/** A discovered addon — its parsed manifest paired with filesystem location */
export interface AddonDescriptor {
  manifest: AddonManifest
  path: string
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────

/** Context object passed to addon lifecycle hooks */
export interface AddonContext {
  /** The addon's descriptor (manifest + path) */
  addon: AddonDescriptor

  /** Modüle ait migrasyonları isteğe bağlı olarak çalıştırmak için SDK fonksiyonu */
  runMigrations?(): Promise<string[]>
}

/**
 * Addon entry point interface (`addon.ts` default export).
 *
 * Lifecycle order per addon:
 *   1. `register()` — Bind services, declare dependencies
 *   2. `boot()`     — Consume services, set up runtime behavior
 *   3. `ready()`    — All addons loaded, system is fully operational
 *   4. `shutdown()` — Graceful teardown on app stop
 */
export interface AddonLifecycle {
  register?(ctx: AddonContext): void | Promise<void>
  boot?(ctx: AddonContext): void | Promise<void>
  ready?(ctx: AddonContext): void | Promise<void>
  shutdown?(ctx: AddonContext): void | Promise<void>
  activate?(ctx: AddonContext): void | Promise<void>
  deactivate?(ctx: AddonContext): void | Promise<void>
}

// ─── Menu System ─────────────────────────────────────────────────────────────

/** A single menu item definition from an addon's `menus.json` */
export interface MenuItem {
  /** Unique identifier for this menu item */
  id: string

  /** Display label */
  name: string

  /** Emoji or icon class */
  icon?: string

  /** Navigation URL */
  route?: string

  /** Sort order within its parent group */
  sequence: number

  /** Nested child items */
  children?: MenuItem[]

  /** Which addon owns this item (set automatically) */
  addonSlug?: string

  /** Optional RBAC permission code required to view this menu item */
  permission?: string
}

// ─── Settings System ─────────────────────────────────────────────────────────

/** A configuration section registered by an addon */
export interface SettingDefinition {
  /** Unique identifier */
  id: string

  /** Display title */
  name: string

  /** Short description of the setting */
  description: string

  /** Icon class (Tabler icons) */
  icon: string

  /** Target configuration route */
  route: string

  /** Grouping category (e.g. "Ürün Yönetimi", "Stok & Depo", "Genel") */
  group: string

  /** Sort order within group */
  sequence?: number

  /** Owning addon slug */
  addonSlug?: string

  /** Optional count badge (e.g. "12 Kategori") */
  badge?: string
}
