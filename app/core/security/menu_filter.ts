import type User from '../../../addons/base/models/user.ts'
import type { AddonDescriptor, MenuItem } from '../addons/types.ts'

/**
 * Authoritative mapping between addon slugs and the minimum permission(s)
 * required to view/access that module in the UI (OR logic).
 *
 * - 'public': visible to all authenticated users
 * - 'superuser': visible only to platform superusers
 * - string[]: visible if the user holds at least one of the listed permissions
 */
export const ADDON_ACCESS_PERMISSIONS: Record<string, readonly string[] | 'public' | 'superuser'> =
  {
    base: 'public',
    portal: 'public',
    platform_admin: 'superuser',
    contacts: ['contacts.view'],
    product: ['product.view'],
    sales: ['sales.order.read', 'sales.order.view'],
    crm: ['crm.lead.view'],
    invoicing: ['invoicing.invoice.view'],
    purchase: ['purchase.order.view'],
    stock: ['stock.inventory.view'],
    mrp: ['mrp.bom.manage', 'mrp.order.create', 'mrp.order.produce'],
    hr: ['hr.employee.view'],
    pos: ['pos.terminal.use'],
    helpdesk: ['helpdesk.ticket.view'],
    project: ['project.view'],
    quality: ['quality.overview.view'],
  }

/**
 * Menu IDs that require system administration privileges.
 */
const SYSTEM_ADMIN_MENU_IDS = new Set(['base_apps', 'base_settings'])

/**
 * Check whether a user is allowed to see and access a given addon.
 */
export function canAccessAddon(
  slug: string,
  user: User,
  userPermissions: ReadonlySet<string>
): boolean {
  if (user.isSuperuser) return true

  const rule = ADDON_ACCESS_PERMISSIONS[slug]
  if (!rule || rule === 'public') return true
  if (rule === 'superuser') return false

  return rule.some((perm) => userPermissions.has(perm))
}

/**
 * Recursively filter a MenuItem tree according to the user's permissions.
 * Returns a fresh cloned array without mutating the shared MenuAggregator tree.
 */
export function filterMenuTreeForUser(
  menus: MenuItem[],
  user: User,
  userPermissions: ReadonlySet<string>
): MenuItem[] {
  if (user.isSuperuser) {
    return menus
  }

  const result: MenuItem[] = []

  for (const item of menus) {
    if (SYSTEM_ADMIN_MENU_IDS.has(item.id) && !userPermissions.has('base.system.manage')) {
      continue
    }

    if (item.addonSlug && !canAccessAddon(item.addonSlug, user, userPermissions)) {
      continue
    }

    if (item.permission && !userPermissions.has(item.permission)) {
      continue
    }

    const cloned: MenuItem = { ...item }
    if (item.children?.length) {
      cloned.children = filterMenuTreeForUser(item.children, user, userPermissions)
    }

    result.push(cloned)
  }

  return result
}

/**
 * Filter active addon descriptors so dashboards and app drawers only display
 * modules the current user is authorized to open.
 */
export function filterAddonsForUser(
  addons: AddonDescriptor[],
  user: User,
  userPermissions: ReadonlySet<string>
): AddonDescriptor[] {
  if (user.isSuperuser) {
    return addons
  }

  return addons.filter((addon) => canAccessAddon(addon.manifest.slug, user, userPermissions))
}
