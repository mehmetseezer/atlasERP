import { __, dateTimeText } from '@atlas/kernel'
import type { Principal } from '@atlas/kernel'
import type { Authorizer } from '@atlas/core-security'
import type { RegisteredNavigation } from '@atlas/core-runtime'

/**
 * Uygulama kabuğu (packages/ui `ui::components/layout`) için host verisi.
 * Registry'deki layout.requiresContext listesini karşılar: menüler modüllerin
 * navigation kayıtlarından üretilir ve kullanıcının izinlerine göre süzülür
 * (görünmeyen öğe yetki vermez; yetki yine route ve bus'ta denetlenir).
 */
export interface ShellMenu {
  id: string
  name: string
  icon: string
  route: string
  sequence: number
  module: string
  children: ShellMenu[]
}

/** Modül Oluşturucu (http/builder_routes.ts): menüde yalnızca ATLAS_MODULE_BUILDER açıkken görünür. */
export const BUILDER_PERMISSION = 'base.settings.manage'
const BUILDER = '/_dev/builder'
const builderPage = (id: string, name: string, icon: string, path: string, sequence: number): ShellMenu => ({
  id: `dev.builder.${id}`,
  name,
  icon: `ti ti-${icon}`,
  route: `${BUILDER}${path}`,
  sequence,
  module: 'dev',
  children: [],
})
/** Menü her istekte kurulur: adlar isteğin dilindedir. */
export const builderMenu = (): ShellMenu => ({
  id: 'dev.builder',
  name: __('Modül Oluşturucu'),
  icon: `${BUILDER}/icons/knot-slate.svg`,
  route: BUILDER,
  sequence: 9999,
  module: 'dev',
  children: [
    builderPage('home', __('Başlangıç'), 'home', '', 1),
    builderPage('programs', __('Hazır programlar'), 'apps', '/programs', 2),
    builderPage('modules', __('Modüller'), 'puzzle', '/modules', 3),
    builderPage('entities', __('Kayıt türleri'), 'table', '/entities', 4),
    builderPage('flows', __('Süreçler'), 'timeline', '/flows', 5),
    builderPage('pages', __('Sayfalar'), 'layout-dashboard', '/pages', 6),
    builderPage('queries', __('Sorgular'), 'table-options', '/queries', 7),
    builderPage('map', __('İlişki haritası'), 'sitemap', '/map', 8),
    builderPage('check', __('Denetim'), 'shield-check', '/check', 9),
    builderPage('guide', __('Rehber'), 'book', '/guide', 10),
  ],
})

/** Yedekleme (http/backup_routes.ts) platform sayfasıdır; menüde base'in "Kurulum" grubunda durur. */
export const BACKUP_PERMISSION = 'base.backup.manage'
export const BACKUP_ROUTE = '/system/backups'

export async function menusFor(
  navigation: readonly RegisteredNavigation[],
  principal: Principal | undefined,
  authorizer: Authorizer,
  companyId?: string
): Promise<ShellMenu[]> {
  if (!principal) return []
  const visible = async (item: RegisteredNavigation) =>
    item.permission === undefined || (await authorizer.can(principal, item.permission, companyId))
  const build = async (item: RegisteredNavigation): Promise<ShellMenu | undefined> => {
    if (!(await visible(item))) return undefined
    const children: ShellMenu[] = []
    for (const child of item.children) {
      const built = await build(child)
      if (built) children.push(built)
    }
    return {
      id: item.id,
      name: __(item.label),
      icon: item.icon ?? 'ti ti-apps',
      route: item.route.path,
      sequence: item.order,
      module: item.owner,
      children,
    }
  }
  const menus: ShellMenu[] = []
  for (const item of navigation) {
    const built = await build(item)
    if (built) menus.push(built)
  }
  const setup = flatten(menus).find((m) => m.id === 'base.admin.setup')
  if (setup && (await authorizer.can(principal, BACKUP_PERMISSION, companyId))) {
    setup.children.push({ id: 'base.admin.backups', name: __('Yedekleme'), icon: 'ti ti-database', route: BACKUP_ROUTE, sequence: 0, module: setup.module, children: [] })
  }
  // Bütün sayfaları yetkiye takılan grup, tıklanınca 403 veren boş bir satır olarak kalmasın
  const groups = new Set(registered(navigation).filter((n) => n.children.length).map((n) => n.id))
  const prune = (items: ShellMenu[]): ShellMenu[] =>
    items.map((m) => ({ ...m, children: prune(m.children) })).filter((m) => m.children.length || !groups.has(m.id))
  return menus.map((m) => ({ ...m, children: prune(m.children) }))
}

function registered(items: readonly RegisteredNavigation[]): RegisteredNavigation[] {
  return items.flatMap((n) => [n, ...registered(n.children)])
}

function flatten(menus: readonly ShellMenu[] | undefined): ShellMenu[] {
  return (menus ?? []).flatMap((m) => [m, ...flatten(m.children)])
}

function stripQuery(url: string): string {
  return (url ?? '/').split('?')[0] ?? '/'
}

function matchLength(route: string, current: string): number {
  return current === route || current.startsWith(`${route}/`) ? route.length : -1
}

/** Modül, kendi rotası ya da alt menülerinden birinin rotası en uzun eşleşen modüldür. */
export function resolveActiveModule(menus: ShellMenu[] | undefined, path: string): ShellMenu | null {
  const current = stripQuery(path)
  let best: ShellMenu | null = null
  let bestLength = -1
  for (const m of menus ?? []) {
    const length = Math.max(...[m, ...flatten(m.children)].map((x) => matchLength(x.route, current)))
    if (length > bestLength) {
      best = m
      bestLength = length
    }
  }
  return bestLength >= 0 ? best : null
}

export function resolvePageTitle(menus: ShellMenu[] | undefined, path: string): string {
  const current = stripQuery(path)
  const match = flatten(menus)
    .filter((m) => current === m.route || current.startsWith(`${m.route}/`))
    .sort((a, b) => b.route.length - a.route.length)[0]
  return match ? `${match.name} · Atlas ERP` : 'Atlas ERP'
}

/**
 * Sekmeler ve son kullanılanlar yalnızca ikon sınıfı gösterir: modülün SVG ikonu yerine aynı
 * sayfaya giden alt menünün, yoksa ilk alt menünün ikonu verilir.
 */
function classIcon(menu: ShellMenu): string {
  const isClass = (m: ShellMenu) => m.icon.startsWith('ti ')
  if (isClass(menu)) return menu.icon
  const items = flatten(menu.children).filter(isClass)
  return (items.find((m) => m.route === menu.route && !m.children.length) ?? items[0])?.icon ?? 'ti ti-apps'
}

interface MenuEntry {
  id: string
  name: string
  route: string
  icon: string
  module: string
  /** 0 modül, 1 grup ya da sayfa, 2 grubun sayfası (kenar menüdeki modül paneli ağacı bundan kurar). */
  depth: number
}

export function flattenMenusForSearch(menus: ShellMenu[] | undefined): MenuEntry[] {
  const list = (items: readonly ShellMenu[] | undefined, depth: number): MenuEntry[] =>
    (items ?? []).flatMap((m) => [
      { id: m.id, name: m.name, route: m.route, icon: classIcon(m), module: m.module, depth },
      ...list(m.children, depth + 1),
    ])
  return list(menus, 0)
}

export function registerShellGlobals(edge: { global: (key: string, value: unknown) => unknown }): void {
  edge.global('resolveActiveModule', resolveActiveModule)
  edge.global('resolvePageTitle', resolvePageTitle)
  edge.global('flattenMenusForSearch', flattenMenusForSearch)
  edge.global('resolveQuickCreateRoute', () => null)
  edge.global('resolveModuleColor', () => '#0f6cbd')
  edge.global('appEnv', process.env.NODE_ENV ?? 'development')
  edge.global('formatDateTime', (value: unknown) => formatDisplayDate(value, true))
  edge.global('formatDate', (value: unknown) => formatDisplayDate(value, false))
  edge.global('viteEntrypoints', ['apps/server/resources/css/app.css', 'packages/ui/js/index.js'])
}

/** Görüntüleme saat dilimi: veri UTC saklanır, kullanıcıya yerel saatle gösterilir. */
const DISPLAY_TZ = process.env.ATLAS_DISPLAY_TZ ?? 'Europe/Istanbul'

export function formatDisplayDate(value: unknown, withTime: boolean): string {
  if (value === null || value === undefined || value === '') return ''
  const date =
    value instanceof Date
      ? value
      : typeof (value as { toJSDate?: unknown }).toJSDate === 'function'
        ? (value as { toJSDate: () => Date }).toJSDate()
        : new Date(String(value))
  if (Number.isNaN(date.getTime())) return String(value)
  return dateTimeText(date, { timeZone: DISPLAY_TZ, time: withTime })
}
