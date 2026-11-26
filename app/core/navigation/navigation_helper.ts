import type { AddonDescriptor, MenuItem } from '../addons/types.ts'

export interface FlatSearchMenuItem {
  id: string
  name: string
  route: string
  icon: string
  parent: string
}

/**
 * Authoritative quick-create route map per module prefix.
 */
const MODULE_CREATE_ROUTES: Array<{ prefix: string; createRoute: string }> = [
  { prefix: '/sales', createRoute: '/sales/create' },
  { prefix: '/purchase', createRoute: '/purchase/create' },
  { prefix: '/product', createRoute: '/product/create' },
  { prefix: '/invoicing', createRoute: '/invoicing/create' },
  { prefix: '/crm', createRoute: '/crm/create' },
  { prefix: '/contacts', createRoute: '/contacts/create' },
  { prefix: '/project', createRoute: '/project/create' },
  { prefix: '/hr/leaves', createRoute: '/hr/leaves/create' },
  { prefix: '/hr', createRoute: '/hr/employees/create' },
  { prefix: '/helpdesk', createRoute: '/helpdesk/create' },
  { prefix: '/mrp', createRoute: '/mrp/orders/create' },
  { prefix: '/stock', createRoute: '/stock/transfers' },
  { prefix: '/quality', createRoute: '/quality/checks' },
]

function normalizePath(url: string): string {
  return (url || '/').split('?')[0].replace(/\/+$/, '') || '/'
}

function matchesRoute(currentPath: string, route?: string): boolean {
  if (!route || route === '/') return false
  const clean = normalizePath(route)
  return currentPath === clean || currentPath.startsWith(`${clean}/`)
}

/**
 * Resolve the currently active top-level module from the permission-filtered sidebar menu tree.
 * Replaces duplicated 25-line inline Edge logic in sidebar.edge and topbar.edge.
 */
export function resolveActiveModule(menus: MenuItem[], rawUrl: string): MenuItem | null {
  if (!Array.isArray(menus) || menus.length === 0) return null
  const currentPath = normalizePath(rawUrl)
  if (currentPath === '/') return null

  return (
    menus.find((m) => {
      if (matchesRoute(currentPath, m.route)) return true
      if (m.id === 'invoicing' && currentPath.startsWith('/accounting')) return true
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
  if (!Array.isArray(activeAddons)) return '#0f172a'
  const cleanRouteSlug = (menu.route || '').replace(/^\//, '').split('/')[0]
  const match = activeAddons.find(
    (a) =>
      a.manifest.slug === menu.addonSlug ||
      a.manifest.slug === menu.id ||
      a.manifest.slug === cleanRouteSlug ||
      a.manifest.routePrefix === cleanRouteSlug
  )
  return match?.manifest.color || '#0f172a'
}

/**
 * Resolve the context-aware quick-create URL for the current page, respecting visible menus.
 */
export function resolveQuickCreateRoute(menus: MenuItem[], rawUrl: string): string | null {
  const currentPath = normalizePath(rawUrl)
  const visiblePrefixes = new Set(
    (menus || []).filter((m) => m.route && m.route !== '/').map((m) => normalizePath(m.route!))
  )

  for (const entry of MODULE_CREATE_ROUTES) {
    if (currentPath === entry.prefix || currentPath.startsWith(`${entry.prefix}/`)) {
      const rootPrefix = '/' + entry.prefix.replace(/^\//, '').split('/')[0]
      if (visiblePrefixes.size === 0 || visiblePrefixes.has(rootPrefix)) {
        return entry.createRoute
      }
    }
  }

  // Fallback to the first permitted module that has a create route
  for (const entry of MODULE_CREATE_ROUTES) {
    const rootPrefix = '/' + entry.prefix.replace(/^\//, '').split('/')[0]
    if (visiblePrefixes.has(rootPrefix)) {
      return entry.createRoute
    }
  }

  return null
}

/**
 * Resolve dynamic browser tab <title> based on active module and matched sub-menu item.
 */
export function resolvePageTitle(menus: MenuItem[], rawUrl: string): string {
  const currentPath = normalizePath(rawUrl)
  if (currentPath === '/') return 'Genel Bakış — Atlas ERP'
  if (currentPath.startsWith('/apps')) return 'Uygulamalar — Atlas ERP'
  if (currentPath.startsWith('/settings')) return 'Sistem Ayarları — Atlas ERP'

  const activeMod = resolveActiveModule(menus, currentPath)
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
