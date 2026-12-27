import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import { readTours } from '@atlas/sdk'
import type {
  HttpMethod,
  HttpRegistry,
  ModuleManifest,
  ModuleTours,
  NavigationItem,
  NavigationRegistry,
  RouteDefinition,
  WidgetDefinition,
  WidgetRegistry,
} from '@atlas/sdk'

/** Kayıtlı bir route: modül önekiyle birleştirilmiş tam yol ve tam ad. */
export interface RegisteredRoute {
  readonly owner: string
  /** '<modül>.<ad>' */
  readonly name: string
  readonly method: HttpMethod
  /** '/<modül>/...' */
  readonly path: string
  readonly definition: RouteDefinition
}

export interface RegisteredNavigation {
  readonly owner: string
  /** '<modül>.<id>' */
  readonly id: string
  readonly label: string
  readonly icon: string | undefined
  readonly route: RegisteredRoute
  /** Öğeyi görmek için gereken izin; public route'larda undefined. */
  readonly permission: string | undefined
  readonly order: number
  readonly children: readonly RegisteredNavigation[]
}

/** Ana sayfa bileşeni (ADR-0035) */
export interface RegisteredQuickAction {
  readonly owner: string
  readonly label: string
  readonly order: number
  readonly path: string
  readonly permission: string
}

export interface RegisteredWidget {
  readonly owner: string
  /** '<modül>.<id>' */
  readonly id: string
  /** Bileşeni görmek için gereken izinlerin hepsi */
  readonly permissions: readonly string[]
  readonly definition: WidgetDefinition
}

export interface RegisteredViews {
  readonly owner: string
  /** Edge disk adı = modül id ('example::notes/index'). */
  readonly disk: string
  readonly path: string
}

/** Modül klasörünün kökündeki icon.svg; navigation'da 'svg:<modül>' ile kullanılır. */
export interface RegisteredIcon {
  readonly owner: string
  readonly path: string
}

/** Çeviri kataloğu (core-services TranslationCatalog) */
export interface Translations {
  load(owner: string, dir: string): void
  removeOwner(owner: string): void
}

const SEGMENT = /^(?:[a-z0-9][a-z0-9_-]*|:[a-z][a-zA-Z0-9_]*)$/
const ROUTE_NAME = /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/
const WIDGET_ID = /^[a-z][a-z0-9-]*$/
const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/** `menu` verilen öğeler modülün o adlı grubuna taşınır; olmayan grup sona eklenir, boşalan grup kalkar. */
function grouped(item: NavigationItem): NavigationItem {
  const groups = item.children ?? []
  const away = (group: NavigationItem, child: NavigationItem) => !!child.menu && child.menu !== group.label
  const moved = groups.flatMap((g) => (g.children ?? []).filter((c) => away(g, c)))
  if (!moved.length) return item
  const kept = groups.flatMap((g): NavigationItem[] => {
    const children = [...(g.children ?? []).filter((c) => !away(g, c)), ...moved.filter((c) => c.menu === g.label)]
    return g.children?.length && !children.length ? [] : [{ ...g, ...(g.children || children.length ? { children } : {}) }]
  })
  const labels = [...new Set(moved.map((c) => c.menu!))].filter((label) => !groups.some((g) => g.label === label))
  const added = labels.map((label, i): NavigationItem => {
    const children = moved.filter((c) => c.menu === label)
    const [first] = children
    return { id: `${item.id}.menu-${i + 1}`, label, ...(first!.icon ? { icon: first!.icon } : {}), route: item.route, children }
  })
  return { ...item, children: [...kept, ...added] }
}

/**
 * Sunum kayıtları (PDF 3.10, 12.1 Aşama 4): route, view ve navigation.
 * Her kayıt modülün kendi namespace'iyle yapılır (/<modül>, '<modül>.' adı,
 * '<modül>::' görünüm diski). Route'lar deny-by-default'tur: permission ya
 * da açık public bildirimi olmayan route kaydolmaz (PDF 3.7, 8.6).
 */
export class PresentationRegistry {
  readonly #routes = new Map<string, RegisteredRoute>()
  readonly #routeKeys = new Map<string, string>()
  readonly #navigation = new Map<string, RegisteredNavigation>()
  readonly #widgets = new Map<string, RegisteredWidget>()
  readonly #views = new Map<string, RegisteredViews>()
  readonly #actions: RegisteredQuickAction[] = []
  readonly #icons = new Map<string, RegisteredIcon>()
  readonly #roots = new Map<string, string>()
  readonly #tours = new Map<string, ModuleTours>()
  readonly #translations: Translations | undefined

  constructor(translations?: Translations) {
    this.#translations = translations
  }

  /** Modül için HttpRegistry üretir; 'routes' kabiliyeti bildirilmemişse her kayıt reddedilir. */
  httpFor(manifest: ModuleManifest): HttpRegistry {
    const owner = manifest.id
    const prefix = `/${owner}`
    const declaredPermissions = new Set(manifest.permissions)
    const routes = this.#routes
    const routeKeys = this.#routeKeys
    return {
      prefix,
      route(definition: RouteDefinition) {
        if (!manifest.capabilities.includes('routes')) {
          throw new ValidationError(__('{owner}: route kaydı için manifest capabilities içinde "routes" bildirilmeli.', { owner }))
        }
        if (!definition || typeof definition.handle !== 'function') {
          throw new ValidationError(__('{owner}: route tanımında handle() eksik.', { owner }))
        }
        if (!METHODS.has(definition.method)) throw new ValidationError(__('{owner}: geçersiz HTTP metodu "{method}".', { owner, method: definition.method }))
        if (!ROUTE_NAME.test(definition.name ?? '')) {
          throw new ValidationError(__('{owner}: geçersiz route adı "{name}".', { owner, name: definition.name }))
        }
        assertAccess(owner, definition, declaredPermissions)
        const path = joinPath(prefix, definition.path, owner)
        if (definition.list && (definition.method !== 'GET' || path.includes(':')))
          throw new ValidationError(__('{owner}: "{name}" liste sayfası parametresiz bir GET route’u olmalı.', { owner, name: definition.name }))
        if (definition.record) {
          const { type, edit, messages } = definition.record
          if (definition.method !== 'GET' || !path.endsWith('/:id'))
            throw new ValidationError(__('{owner}: "{name}" kayıt sayfası "/:id" ile biten bir GET route’u olmalı.', { owner, name: definition.name }))
          // Noktasız tür base'in kendi denetim adıdır (`company`, `user`).
          if (type.includes('.') && !type.startsWith(`${owner}.`)) throw new ValidationError(__('{owner}: "{name}" yalnızca kendi kayıt türünü gösterebilir: {type}', { owner, name: definition.name, type }))
          for (const permission of [edit, messages?.permission ?? []].flat())
            if (!declaredPermissions.has(permission))
              throw new ValidationError(__('{owner}: "{name}" manifest’te bildirilmemiş bir izin kullanıyor: {permission}', { owner, name: definition.name, permission }))
        }
        const name = `${owner}.${definition.name}`
        if (routes.has(name)) throw new ConflictError(__('Route adı "{name}" zaten kayıtlı.', { name }))
        const key = `${definition.method} ${path.replace(/:[^/]+/g, ':')}`
        const clash = routeKeys.get(key)
        if (clash) throw new ConflictError(__('{method} {path} zaten "{clash}" tarafından kayıtlı.', { method: definition.method, path, clash }))
        routes.set(name, Object.freeze({ owner, name, method: definition.method, path, definition }))
        routeKeys.set(key, name)
      },
    }
  }

  /**
   * İstenen yolun kayıt sayfası. Hatalı gönderim formu aynı yolun altından (`/leads/:id/qualify`) yeniden çizer;
   * `nested` ile bunlar da bulunur.
   */
  recordRoute(path: string, nested = false): RegisteredRoute | undefined {
    for (const route of this.#routes.values())
      if (route.definition.record && (route.path === path || (nested && path.startsWith(`${route.path}/`)))) return route
    return undefined
  }

  /** Modül için NavigationRegistry üretir. Bağlanan route önceden kaydedilmiş olmalıdır. */
  navigationFor(manifest: ModuleManifest): NavigationRegistry {
    const owner = manifest.id
    const declaredPermissions = new Set(manifest.permissions)
    const build = (item: NavigationItem, ids: Set<string>): RegisteredNavigation => {
      if (!manifest.capabilities.includes('navigation')) {
        throw new ValidationError(__('{owner}: navigation kaydı için manifest capabilities içinde "navigation" bildirilmeli.', { owner }))
      }
      if (!ROUTE_NAME.test(item.id ?? '')) throw new ValidationError(__('{owner}: geçersiz navigation kimliği "{id}".', { owner, id: item.id }))
      const id = `${owner}.${item.id}`
      if (ids.has(id) || this.#navigation.has(id)) throw new ConflictError(__('Navigation öğesi "{id}" zaten kayıtlı.', { id }))
      ids.add(id)
      if (!item.label?.trim()) throw new ValidationError(__('{owner}: "{id}" navigation öğesinin etiketi boş.', { owner, id }))
      if (item.icon?.startsWith('svg:') && (item.icon !== `svg:${owner}` || !this.#icons.has(owner))) {
        throw new ValidationError(
          __('{owner}: "{id}" ikonu "{icon}" bulunamadı; modül yalnızca kendi klasöründeki icon.svg dosyasını "svg:{owner2}" ile kullanabilir.', { owner, id, icon: item.icon, owner2: owner })
        )
      }
      const route = this.#routes.get(`${owner}.${item.route}`)
      if (!route) throw new ValidationError(__('{owner}: "{id}" navigation öğesi kayıtlı olmayan route’a bağlı: {route}', { owner, id, route: item.route }))
      if (route.method !== 'GET' || route.path.includes(':')) {
        throw new ValidationError(__('{owner}: "{id}" navigation öğesi parametresiz bir GET route’una bağlanmalı.', { owner, id }))
      }
      const permission =
        item.permission ?? ('permission' in route.definition.access ? route.definition.access.permission : undefined)
      if (permission !== undefined && !declaredPermissions.has(permission)) {
        throw new ValidationError(__('{owner}: "{id}" navigation öğesi manifest’te bildirilmemiş bir izin kullanıyor: {permission}', { owner, id, permission }))
      }
      return Object.freeze({
        owner,
        id,
        label: item.label,
        icon: item.icon,
        route,
        permission,
        order: item.order ?? 100,
        children: Object.freeze((item.children ?? []).map((child) => build(child, ids))),
      })
    }
    return {
      add: (item: NavigationItem) => {
        const entry = build(grouped(item), new Set())
        this.#navigation.set(entry.id, entry)
      },
    }
  }

  /** Modül için WidgetRegistry üretir; bileşen modülün menüsü gibi 'navigation' kabiliyeti ister. */
  widgetsFor(manifest: ModuleManifest): WidgetRegistry {
    const owner = manifest.id
    const declaredPermissions = new Set(manifest.permissions)
    return {
      define: (definition) => {
        if (!manifest.capabilities.includes('navigation'))
          throw new ValidationError(__('{owner}: ana sayfa bileşeni için manifest capabilities içinde "navigation" bildirilmeli.', { owner }))
        if (!WIDGET_ID.test(definition.id ?? '')) throw new ValidationError(__('{owner}: geçersiz bileşen kimliği "{id}".', { owner, id: definition.id }))
        const id = `${owner}.${definition.id}`
        if (this.#widgets.has(id)) throw new ConflictError(__('Ana sayfa bileşeni "{id}" zaten kayıtlı.', { id }))
        if (!definition.title?.trim() || typeof definition.load !== 'function') throw new ValidationError(__('{owner}: "{id}" bileşeninin başlığı ve load() işlevi olmalı.', { owner, id }))
        const permissions = [definition.permission].flat()
        if (!permissions.length) throw new ValidationError(__('{owner}: "{id}" bileşeni bir izin bildirmeli (deny-by-default).', { owner, id }))
        for (const permission of permissions)
          if (!declaredPermissions.has(permission))
            throw new ValidationError(__('{owner}: "{id}" bileşeni manifest’te bildirilmemiş bir izin kullanıyor: {permission}', { owner, id, permission }))
        this.#widgets.set(id, Object.freeze({ owner, id, permissions: Object.freeze(permissions), definition: definition as unknown as WidgetDefinition }))
      },
      action: ({ label, route: name, order }) => {
        const route = this.#routes.get(`${owner}.${name}`)
        if (!route) throw new ValidationError(__('{owner}: hızlı işlem kayıtlı olmayan bir route\'a gidiyor: {name}', { owner, name }))
        if (!('permission' in route.definition.access)) throw new ValidationError(__('{owner}: hızlı işlemin route\'u izin istemeli: {name}', { owner, name }))
        this.#actions.push(Object.freeze({ owner, label, order, path: route.path, permission: route.definition.access.permission }))
      },
    }
  }

  widgets(): RegisteredWidget[] {
    return [...this.#widgets.values()]
  }

  quickActions(): RegisteredQuickAction[] {
    return [...this.#actions].sort((a, b) => a.order - b.order)
  }

  /** 'views' kabiliyeti bildiren modülün resources/views klasörünü kaydeder. */
  registerViews(manifest: ModuleManifest, moduleDir: string | undefined): void {
    if (!manifest.capabilities.includes('views') || !moduleDir) return
    const path = join(moduleDir, 'resources', 'views')
    if (!existsSync(path) || !statSync(path).isDirectory()) {
      throw new ValidationError(__('{id}: "views" kabiliyeti bildirilmiş ama resources/views klasörü yok.', { id: manifest.id }))
    }
    this.#views.set(manifest.id, Object.freeze({ owner: manifest.id, disk: manifest.id, path }))
  }

  /** Modülün kökünde icon.svg varsa kaydeder (isteğe bağlı). */
  registerIcon(manifest: ModuleManifest, moduleDir: string | undefined): void {
    if (!moduleDir) return
    this.#roots.set(manifest.id, moduleDir)
    const path = join(moduleDir, 'icon.svg')
    if (!existsSync(path) || !statSync(path).isFile()) return
    this.#icons.set(manifest.id, Object.freeze({ owner: manifest.id, path }))
  }

  /** Modülün tanıtım turu metinleri: resources/tours.json (isteğe bağlı, ADR-0062). */
  registerTours(manifest: ModuleManifest, moduleDir: string | undefined): void {
    const path = moduleDir && join(moduleDir, 'resources', 'tours.json')
    if (!path || !existsSync(path)) return
    try {
      this.#tours.set(manifest.id, readTours(JSON.parse(readFileSync(path, 'utf8'))))
    } catch (error) {
      throw new ValidationError(__('{id}: resources/tours.json okunamadı. {message}', { id: manifest.id, message: (error as Error).message }))
    }
  }

  /** Modülün çeviri kataloğu: i18n/<dil>.json (isteğe bağlı, ADR-0064). */
  registerTranslations(manifest: ModuleManifest, moduleDir: string | undefined): void {
    if (moduleDir) this.#translations?.load(manifest.id, join(moduleDir, 'i18n'))
  }

  tours(owner: string): ModuleTours | undefined {
    return this.#tours.get(owner)
  }

  /** Tasarlanan sayfanın CSS ya da JS dosyası: <modül>/resources/pages/<sayfa>.css */
  pageFile(owner: string, file: string): string | undefined {
    const root = this.#roots.get(owner)
    if (!root || !/^[a-z][a-z0-9-]*\.(css|js)$/.test(file)) return undefined
    const path = join(root, 'resources/pages', file)
    return existsSync(path) ? path : undefined
  }

  icon(owner: string): RegisteredIcon | undefined {
    return this.#icons.get(owner)
  }

  routes(): RegisteredRoute[] {
    return [...this.#routes.values()]
  }

  route(name: string): RegisteredRoute | undefined {
    return this.#routes.get(name)
  }

  /** CI'da ayrıca listelenen public uçlar (PDF 3.7). */
  publicRoutes(): RegisteredRoute[] {
    return this.routes().filter((r) => !('permission' in r.definition.access))
  }

  navigation(): RegisteredNavigation[] {
    return [...this.#navigation.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  }

  views(): RegisteredViews[] {
    return [...this.#views.values()]
  }

  removeOwner(owner: string): void {
    for (const [name, route] of this.#routes) {
      if (route.owner !== owner) continue
      this.#routes.delete(name)
      for (const [key, value] of this.#routeKeys) if (value === name) this.#routeKeys.delete(key)
    }
    for (const [id, item] of this.#navigation) if (item.owner === owner) this.#navigation.delete(id)
    for (const [id, widget] of this.#widgets) if (widget.owner === owner) this.#widgets.delete(id)
    this.#actions.splice(0, this.#actions.length, ...this.#actions.filter((a) => a.owner !== owner))
    this.#views.delete(owner)
    this.#icons.delete(owner)
    this.#roots.delete(owner)
    this.#tours.delete(owner)
    this.#translations?.removeOwner(owner)
  }
}

function assertAccess(owner: string, definition: RouteDefinition, declared: ReadonlySet<string>): void {
  const access = definition.access as unknown
  const name = `${owner}.${definition.name}`
  if (!access || typeof access !== 'object') {
    throw new ValidationError(__('{name}: route bir permission bildirmeli ya da açıkça public olmalı (deny-by-default).', { name }))
  }
  if ('public' in access) {
    if ((access as { public: unknown }).public !== true) throw new ValidationError(__('{name}: public yalnızca true olabilir.', { name }))
    return
  }
  if ('publicLink' in access) {
    const type = (access as { publicLink: unknown }).publicLink
    if (typeof type !== 'string' || !type.startsWith(`${owner}.`)) throw new ValidationError(__('{name}: dışarıya açık bağlantı yalnızca modülün kendi kayıt türüne verilir: {type}', { name, type: String(type) }))
    if (!definition.path.split('/').includes(':token')) throw new ValidationError(__('{name}: dışarıya açık bağlantının yolunda ":token" olmalı.', { name }))
    if (definition.uploads || definition.record || definition.list) throw new ValidationError(__('{name}: dışarıya açık bağlantı dosya almaz, kayıt ya da liste sayfası olamaz.', { name }))
    return
  }
  if ('permission' in access) {
    const permission = (access as { permission: unknown }).permission
    if (typeof permission !== 'string' || !declared.has(permission)) {
      throw new ValidationError(__('{name}: route manifest’te bildirilmemiş bir izin kullanıyor: {permission}', { name, permission: String(permission) }))
    }
    return
  }
  throw new ValidationError(__('{name}: route bir permission bildirmeli ya da açıkça public olmalı (deny-by-default).', { name }))
}

function joinPath(prefix: string, path: string, owner: string): string {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new ValidationError(__('{owner}: route yolu \'/\' ile başlamalı: {path}', { owner, path: String(path) }))
  }
  if (path === '/') return prefix
  const segments = path.slice(1).split('/')
  for (const segment of segments) {
    if (!SEGMENT.test(segment)) throw new ValidationError(__('{owner}: geçersiz route yolu bölümü "{segment}" ({path}).', { owner, segment, path }))
  }
  return `${prefix}/${segments.join('/')}`
}
