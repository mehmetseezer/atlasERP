/**
 * module:new şablonları (Mimari Kitapçık 9.4, Modül Kitapçığı "Modül anatomisi"). Çıktı, referans
 * modüllerin (contacts, product, sales) kalıbıdır: composition root, ScopedTable tabloları, izin ve
 * menü kaydı, D365 düzeninde çalışma alanı. `// atlas:` işaretçileri make:entity'nin ekleme
 * noktalarıdır.
 */
import { pascal, q } from '../../src/naming.ts'

export interface ModuleContext {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly icon: string
  readonly order: number
}

const T = (id: string) => `${pascal(id)}Tables`

export function manifest(c: ModuleContext): string {
  return `${JSON.stringify(
    {
      id: c.id,
      name: c.name,
      version: '0.1.0',
      entry: './index.ts',
      trust: 'internal',
      platform: { core: '^1.0.0', sdk: '^1.0.0' },
      dependencies: { required: { base: '^1.0.0' }, optional: {} },
      capabilities: ['routes', 'views', 'navigation', 'migrations'],
      data: { tablePrefix: `${c.id.replace(/-/g, '_')}_`, tables: [] },
      events: { publishes: [], subscribes: [] },
      permissions: [`${c.id}.workspace.read`],
    },
    null,
    2
  )}\n`
}

export function packageJson(c: ModuleContext): string {
  return `${JSON.stringify(
    {
      name: `@atlas/addon-${c.id}`,
      version: '0.1.0',
      private: true,
      type: 'module',
      description: c.description,
      exports: { '.': './index.ts', './contracts': './contracts/index.ts' },
      dependencies: { '@atlas/kernel': '*', '@atlas/sdk': '*' },
    },
    null,
    2
  )}\n`
}

export function entry(c: ModuleContext): string {
  return `/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { ${camelTables(c.id)} } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
// atlas:imports

export default defineModule({
  register(ctx) {
    const t = ${camelTables(c.id)}(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      // atlas:commands
    ]
    const queries: unknown[] = [
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    void t
  },
  boot(ctx) {
    ctx.logger.info(${q(`${c.id} modülü hazır`)})
  },
})
`
}

const camelTables = (id: string) => {
  const p = pascal(id)
  return `${p.charAt(0).toLowerCase()}${p.slice(1)}Tables`
}

export function applicationTables(c: ModuleContext): string {
  return `/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
// atlas:row-imports

export interface ${T(c.id)} {
  // atlas:table-types
}
`
}

export function infrastructureTables(c: ModuleContext): string {
  return `import type { RegisterContext } from '@atlas/sdk'
import type { ${T(c.id)} } from '../application/tables.ts'
// atlas:row-imports

export function ${camelTables(c.id)}(data: RegisterContext['data']): ${T(c.id)} {
  return {
    // atlas:tables
  }
}
`
}

export function contractsIndex(c: ModuleContext): string {
  return `/** ${c.name} modülünün dışa açık sözleşmeleri: diğer modüller yalnızca buradan import eder. */
// atlas:exports
export {}
`
}

export function permissions(c: ModuleContext): string {
  return `import type { PermissionRegistry } from '@atlas/sdk'

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define(${q(`${c.id}.workspace.read`)}, { label: ${q(`${c.name} çalışma alanını görüntüle`)} })
  // atlas:permissions
}
`
}

export function navigation(c: ModuleContext): string {
  return `import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide ${q(c.name)}. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: ${q(c.id)},
    label: ${q(c.name)},
    icon: ${q(c.icon)},
    route: 'workspace.index',
    order: ${c.order},
    children: [
      {
        id: ${q(`${c.id}.workspaces`)},
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: ${q(`${c.id}.workspace`)}, label: ${q(c.name)}, icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: ${q(`${c.id}.records`)},
        label: 'Kayıtlar',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          // atlas:navigation
        ],
      },
    ],
  })
}
`
}

export function routes(c: ModuleContext): string {
  return `import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  // atlas:records
}

/** ${c.name} ekranları: /${c.id}/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p(${q(`${c.id}.workspace.read`)}), workspace.index],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
`
}

export function workspaceController(c: ModuleContext): string {
  return `/** ${c.name} · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  return respond.view(${q(`${c.id}::workspace`)}, {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
`
}

export function workspaceView(c: ModuleContext): string {
  return `{{-- ${c.name} · Çalışma alanı (üreten: atlas module:new) --}}
@component('ui::components/layout')
  @!component('ui::components/action_pane', { tabs: [{ label: ${q(c.name)}, active: true }], groups: [] })
  @!component('ui::components/page_header', { title: ${q(c.name)}, breadcrumbs: [{ label: ${q(c.name)} }, { label: 'Çalışma alanı' }] })
  <div class="ax-ws">
    <div class="ax-ws__main">
      <section>
        <h2 class="ax-ws__title">Özet</h2>
        @if(tiles.length)
          <div class="ax-tiles">
            @each(t in tiles)
              @!component('ui::components/stat_card', t)
            @end
          </div>
        @else
          @!component('ui::components/empty_state', { icon: 'ti ti-apps', title: 'Henüz kayıt türü yok', description: 'atlas make:entity ile bu modüle ilk kayıt türünü ekleyin.' })
        @end
      </section>
    </div>
    <aside class="ax-ws__side">
      @!component('ui::components/link_list', { groups: sideLinks })
    </aside>
  </div>
@end
`
}

export const formErrors = `/** Komut hatasını forma çevirir (referans modüllerle aynı kalıp). */
import { ConcurrencyError, ConflictError, DomainError, NotFoundError, ValidationError } from '@atlas/kernel'

export interface FormFailure {
  readonly message: string
  readonly fields: Record<string, string>
}

/** Formda gösterilecek hata; beklenmeyen hata yeniden fırlatılır (global hata eşlemesine gider). */
export function formFailure(error: unknown): FormFailure {
  if (error instanceof ValidationError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) fields[issue.path] ??= issue.message
    return { message: error.issues.length ? 'Lütfen işaretli alanları düzeltin.' : error.message, fields }
  }
  if (error instanceof ConcurrencyError) {
    return {
      message: 'Bu kayıt siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.',
      fields: {},
    }
  }
  if (error instanceof ConflictError || error instanceof DomainError || error instanceof NotFoundError)
    return { message: error.message, fields: {} }
  throw error
}

export const str = (v: unknown) => (typeof v === 'string' ? v : '')
export const flag = (v: unknown) => v === 'true' || v === 'on' || v === '1'
`

export const messagesPartial = `{{-- Kayıt sonucu ve form hatası mesajı --}}
@if(typeof saved !== 'undefined' && saved)
  @!component('ui::components/alert', { variant: 'success', message: saved, layout: 'singleline' })
  <div style="height: 12px"></div>
@end
@if(typeof failure !== 'undefined' && failure)
  @!component('ui::components/alert', { variant: 'danger', message: failure.message, layout: 'singleline' })
  <div style="height: 12px"></div>
@end
`
