import type { AddonDescriptor, MenuItem } from '../addons/types.ts'

export interface FlatSearchMenuItem {
  id: string
  name: string
  route: string
  icon: string
  parent: string
}

function normalizePath(url: string): string {
  return (url || '/').split('?')[0].replace(/\/+$/, '') || '/'
}

function matchesRoute(currentPath: string, route?: string): boolean {
  if (!route || route === '/') return false
  const clean = normalizePath(route)
  return currentPath === clean || currentPath.startsWith(`${clean}/`)
}

function findMatchingAddon(
  menu: MenuItem,
  activeAddons: AddonDescriptor[] | undefined
): AddonDescriptor | undefined {
  if (!Array.isArray(activeAddons)) return undefined
  const cleanRouteSlug = (menu.route || '').replace(/^\//, '').split('/')[0]
  return activeAddons.find(
    (a) =>
      a.manifest.slug === menu.addonSlug ||
      a.manifest.slug === menu.id ||
      a.manifest.slug === cleanRouteSlug ||
      a.manifest.routePrefix === cleanRouteSlug
  )
}

function getAddonPrefix(addon: AddonDescriptor): string {
  if (addon.manifest.routePrefix !== undefined) {
    return addon.manifest.routePrefix ? `/${addon.manifest.routePrefix.replace(/^\/+/, '')}` : '/'
  }
  return `/${addon.manifest.slug}`
}

/**
 * Resolve the currently active top-level module from the permission-filtered sidebar menu tree.
 * 100% dynamic & manifest-driven (honors addon `routeAliases` with zero hardcoded module names).
 */
export function resolveActiveModule(
  menus: MenuItem[],
  rawUrl: string,
  activeAddons?: AddonDescriptor[]
): MenuItem | null {
  if (!Array.isArray(menus) || menus.length === 0) return null
  const currentPath = normalizePath(rawUrl)
  if (currentPath === '/') return null

  return (
    menus.find((m) => {
      if (matchesRoute(currentPath, m.route)) return true

      // Dynamic manifest-declared routeAliases (e.g. invoicing -> ["/accounting"])
      const addon = findMatchingAddon(m, activeAddons)
      if (addon?.manifest.routeAliases?.some((alias) => matchesRoute(currentPath, alias))) {
        return true
      }

      if (m.children?.length) {
        return m.children.some(
          (c) =>
            matchesRoute(currentPath, c.route) ||
            Boolean(c.children?.some((sc) => matchesRoute(currentPath, sc.route)))
        )
      }
      return false
    }) ?? null
  )
}

/**
 * Resolve the brand accent color for a top-level menu item from active addon descriptors.
 */
export function resolveModuleColor(
  menu: MenuItem,
  activeAddons: AddonDescriptor[] | undefined
): string {
  return findMatchingAddon(menu, activeAddons)?.manifest.color || '#0f172a'
}

/**
 * Resolve the context-aware quick-create URL for the current page dynamically
 * from active addon manifests (`quickCreateRoutes` / `quickCreateRoute`),
 * respecting visible permission-filtered menus. Zero hardcoded addon list!
 */
export function resolveQuickCreateRoute(
  menus: MenuItem[],
  rawUrl: string,
  activeAddons?: AddonDescriptor[]
): string | null {
  if (!Array.isArray(activeAddons) || activeAddons.length === 0) return null

  const currentPath = normalizePath(rawUrl)
  const visiblePrefixes = new Set(
    (menus || []).filter((m) => m.route && m.route !== '/').map((m) => normalizePath(m.route!))
  )

  const candidates: Array<{ prefix: string; rootPrefix: string; createRoute: string }> = []

  for (const addon of activeAddons) {
    const rootPrefix = normalizePath(getAddonPrefix(addon))
    if (rootPrefix === '/') continue

    if (Array.isArray(addon.manifest.quickCreateRoutes)) {
      for (const item of addon.manifest.quickCreateRoutes) {
        if (item.prefix && item.route) {
          candidates.push({
            prefix: normalizePath(item.prefix),
            rootPrefix,
            createRoute: item.route,
          })
        }
      }
    }

    if (addon.manifest.quickCreateRoute) {
      candidates.push({
        prefix: rootPrefix,
        rootPrefix,
        createRoute: addon.manifest.quickCreateRoute,
      })
    }
  }

  // Longest prefix matches first (e.g. /hr/leaves before /hr)
  candidates.sort((a, b) => b.prefix.length - a.prefix.length)

  for (const entry of candidates) {
    if (currentPath === entry.prefix || currentPath.startsWith(`${entry.prefix}/`)) {
      if (visiblePrefixes.size === 0 || visiblePrefixes.has(entry.rootPrefix)) {
        return entry.createRoute
      }
    }
  }

  // Fallback to the first permitted addon with a declared quickCreateRoute
  for (const entry of candidates) {
    if (visiblePrefixes.has(entry.rootPrefix)) {
      return entry.createRoute
    }
  }

  return null
}

/**
 * Resolve dynamic browser tab <title> based on active module and matched leaf menu item.
 */
export function resolvePageTitle(
  menus: MenuItem[],
  rawUrl: string,
  activeAddons?: AddonDescriptor[]
): string {
  const currentPath = normalizePath(rawUrl)
  if (currentPath === '/') return 'Genel Bakış — Atlas ERP'
  if (currentPath.startsWith('/apps')) return 'Uygulamalar — Atlas ERP'
  if (currentPath.startsWith('/settings')) return 'Sistem Ayarları — Atlas ERP'

  const activeMod = resolveActiveModule(menus, currentPath, activeAddons)
  if (!activeMod) return 'Atlas ERP'

  let matchedLeaf: string | null = null
  for (const child of activeMod.children || []) {
    // Prefer leaf sub-items over parent section headers when they share the same route
    for (const sub of child.children || []) {
      if (sub.route && normalizePath(sub.route) === currentPath) {
        matchedLeaf = sub.name
        break
      }
    }
    if (matchedLeaf) break
    if (
      (!child.children || child.children.length === 0) &&
      child.route &&
      normalizePath(child.route) === currentPath
    ) {
      matchedLeaf = child.name
      break
    }
  }

  if (matchedLeaf && matchedLeaf !== activeMod.name) {
    return `${matchedLeaf} · ${activeMod.name} — Atlas ERP`
  }
  return `${activeMod.name} — Atlas ERP`
}

/**
 * Flatten the permission-filtered sidebar menu tree into searchable command-palette entries.
 */
export function flattenMenusForSearch(menus: MenuItem[]): FlatSearchMenuItem[] {
  if (!Array.isArray(menus)) return []
  const items: FlatSearchMenuItem[] = []
  const seen = new Set<string>()

  const pushUnique = (entry: FlatSearchMenuItem) => {
    const key = `${entry.route}::${entry.name}`
    if (!entry.route || seen.has(key)) return
    seen.add(key)
    items.push(entry)
  }

  for (const item of menus) {
    if (item.route) {
      pushUnique({
        id: item.id || item.name,
        name: item.name,
        route: item.route,
        icon: item.icon || 'ti ti-layout-grid',
        parent: 'Ana Menü',
      })
    }
    for (const child of item.children || []) {
      if (child.route && (!child.children || child.children.length === 0)) {
        pushUnique({
          id: child.id || child.name,
          name: child.name,
          route: child.route,
          icon: child.icon || item.icon || 'ti ti-layout-grid',
          parent: item.name,
        })
      }
      for (const sub of child.children || []) {
        if (sub.route) {
          pushUnique({
            id: sub.id || sub.name,
            name: sub.name,
            route: sub.route,
            icon: sub.icon || child.icon || item.icon || 'ti ti-layout-grid',
            parent: `${item.name} › ${child.name}`,
          })
        }
      }
    }
  }

  return items
}
