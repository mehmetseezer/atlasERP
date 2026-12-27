/**
 * Ana sayfa (ADR-0035): modüllerin ve host'un bileşenleri, kullanıcının seçtiği düzende.
 *
 *   GET  /               ana sayfa (oturumsuz karşılama)
 *   GET  /home/edit      düzenleme ekranı
 *   GET  /home/widget    tek bileşenin HTML'i (düzenlerken ekleme ve satır sayısı değişimi)
 *   POST /home           düzeni kaydeder; `scope=company` ise şirketin varsayılanı yapar (base.settings.manage)
 *   POST /home/reset     kişisel düzeni siler
 *
 * Düzen kullanıcı ve şirket bazında kayıtlı görünümlerde (core_saved_views) durur. Yalnızca seçimi taşır; veri her
 * açılışta kullanıcının yetkisiyle okunur.
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, AuthorizationError, NotFoundError, __, translated } from '@atlas/kernel'
import { localDate, type ListWidget, type QueryBus, type StatWidget, type WidgetContext, type WidgetDefinition } from '@atlas/sdk'
import { RuntimeTokens, type RegisteredWidget } from '@atlas/core-runtime'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { MAX_LINKS, MAX_WIDGETS, ROW_CHOICES, defaultLayout, greeting, itemOf, parseLayout, readLayout, sizesOf, type HomeItem, type HomeWidget } from './home_layout.ts'
import { urlFor } from './module_routes.ts'
import { flattenMenusForSearch, formatDisplayDate, menusFor, type ShellMenu } from './shell.ts'

const OWN_LAYOUT = 'home.layout'
const COMPANY_LAYOUT = 'home.company-layout'
/** Şirketin varsayılan sayfasını belirleyen izin */
const COMPANY_PERMISSION = 'base.settings.manage'
/** Karşılama alanındaki hızlı işlem sayısı */
const MAX_ACTIONS = 2
const SIZE_LABELS = translated({ small: 'Dar', medium: 'Orta', large: 'Tam' } as const)

interface CatalogEntry extends HomeWidget {
  readonly title: string
  readonly description: string
  readonly icon: string
  /** Bileşen listesindeki grup: modül adı */
  readonly group: string
  readonly load?: ((ctx: WidgetContext) => Promise<unknown>) | undefined
  readonly owner?: string
  readonly brief?: string | undefined
}
interface HomePage {
  readonly title: string
  readonly href: string
  readonly icon: string
  readonly module: string
}

export function registerHomeRoutes(): void {
  const atlas = atlasApplication()
  const views = () => atlas.container.resolve(ServicesTokens.SavedViews)
  const can = async (ctx: HttpContext, permission: string) =>
    !!ctx.atlas.principal && (await atlas.container.resolve(SecurityTokens.Authorizer).can(ctx.atlas.principal, permission, ctx.atlas.companyId))
  const userOf = (ctx: HttpContext) => (ctx.atlas.companyId ? ctx.atlas.principal?.userId : undefined)

  /** Adlar isteğin dilindedir; liste her istekte kurulur. */
  const platform = (): CatalogEntry[] => [
    { id: 'platform.notifications', kind: 'list', title: __('Son bildirimler'), description: __('Size gelen son bildirimler; okunmayanlar işaretlidir.'), icon: 'ti ti-bell', group: __('Genel'), suggest: 1, load: notifications },
    { id: 'platform.links', kind: 'links', title: __('Kısayollarım'), description: __('Seçtiğiniz sayfalara tek tıkla gidin.'), icon: 'ti ti-star', group: __('Genel') },
    { id: 'platform.recents', kind: 'recents', title: __('Son açtıklarım'), description: __('Bu tarayıcıda en son açtığınız sayfalar.'), icon: 'ti ti-history', group: __('Genel') },
    { id: 'platform.modules', kind: 'modules', title: __('Modüller'), description: __('Erişebildiğiniz modüllerin kutucukları.'), icon: 'ti ti-apps', group: __('Genel'), size: 'large', suggest: 2 },
  ]

  async function notifications(ctx: WidgetContext): Promise<ListWidget> {
    const rows = ctx.userId ? await atlas.container.resolve(ServicesTokens.Notifications).list(ctx.userId, { limit: Math.max(...ROW_CHOICES) }) : []
    return {
      items: rows.map((n) => ({
        title: n.title,
        href: `/notifications/${n.id}/open`,
        note: formatDisplayDate(n.createdAt, true),
        ...(n.body ? { detail: n.body } : {}),
        ...(n.readAt ? {} : { badge: { text: __('Yeni'), tone: 'info' as const } }),
      })),
      empty: __('Bildiriminiz yok.'),
    }
  }

  /** Kullanıcının ekleyebileceği bileşenler. Şirket bağlamı yoksa modül verisi okunamaz, yalnızca modüller görünür. */
  async function catalogOf(ctx: HttpContext): Promise<CatalogEntry[]> {
    if (!userOf(ctx)) return platform().filter((w) => w.kind === 'modules')
    const presentation = atlas.container.resolve(RuntimeTokens.Presentation)
    const names = new Map(presentation.navigation().map((n) => [n.owner, n]))
    const allowed = async (w: RegisteredWidget) => {
      if (!atlas.modules().isAvailable(w.owner)) return false
      for (const permission of w.permissions) if (!(await can(ctx, permission))) return false
      return true
    }
    const found: CatalogEntry[] = []
    for (const w of presentation.widgets()) {
      if (!(await allowed(w))) continue
      const { kind, title, description, icon, size, suggest, brief, load }: WidgetDefinition = w.definition
      const shown = { title: __(title), description: __(description), brief: brief && __(brief), group: __(names.get(w.owner)?.label ?? w.owner) }
      found.push({ id: w.id, kind, ...shown, icon, size, suggest, load, owner: w.owner })
    }
    const order = (w: CatalogEntry) => names.get(w.owner!)?.order ?? 999
    return [...platform(), ...found.sort((a, b) => order(a) - order(b))]
  }

  async function layoutOf(ctx: HttpContext, catalog: readonly CatalogEntry[]): Promise<{ items: HomeItem[]; own: boolean }> {
    if (!userOf(ctx)) return { items: defaultLayout(catalog), own: false }
    const own = readLayout((await views().defaultFor(OWN_LAYOUT))?.state, catalog)
    if (own) return { items: own, own: true }
    // Her yöneticinin kaydı ayrıdır; en son kaydedilen geçerlidir.
    const [company] = (await views().list(COMPANY_LAYOUT)).filter((v) => v.shared).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return { items: readLayout(company?.state, catalog) ?? defaultLayout(catalog), own: false }
  }

  /** Aynı sayfadaki bileşenler aynı sorguyu bir kez çalıştırır. */
  function sharedQueries(): QueryBus {
    const bus = atlas.bus()
    const asked = new Map<string, Promise<unknown>>()
    return {
      ask(query, input) {
        const key = `${query.name} ${JSON.stringify(input)}`
        let answer = asked.get(key)
        if (!answer) asked.set(key, (answer = bus.ask(query, input)))
        return answer as never
      },
    }
  }

  /** Bir bileşenin hatası sayfayı bozmaz: kendi kutusunda yazılır. */
  async function widgetView(ctx: HttpContext, entry: CatalogEntry, item: HomeItem, queries: QueryBus) {
    const presentation = atlas.container.resolve(RuntimeTokens.Presentation)
    const { id, kind, title, icon } = entry
    const base = { id, kind, title, icon, size: item.size, rows: item.rows ?? 0, links: item.links ?? [], sizes: sizesOf(entry).map((value) => ({ value, label: SIZE_LABELS[value] })), rowChoices: ROW_CHOICES, error: '', content: {} as unknown }
    if (kind === 'links') {
      const pages = new Map((await pagesOf(ctx)).map((p) => [p.href, p]))
      return { ...base, content: { items: base.links.flatMap((href) => pages.get(href) ?? []) } }
    }
    if (!entry.load) return base
    try {
      const content = await entry.load({
        queries,
        userId: ctx.atlas.principal?.userId ?? undefined,
        today: localDate(new Date()),
        can: (permission) => can(ctx, permission),
        url: (name, params) => urlFor(presentation, `${entry.owner}.${name}`, params),
      })
      return { ...base, content }
    } catch (error) {
      if (error instanceof AuthorizationError) return { ...base, error: __('Bu bilginin tamamını görme izniniz yok.') }
      atlas.logger.error('ana sayfa bileşeni yüklenemedi', { widget: id, error })
      return { ...base, error: __('Bu bileşen şu anda yüklenemiyor.') }
    }
  }

  async function widgetsOf(ctx: HttpContext, catalog: readonly CatalogEntry[], items: readonly HomeItem[], queries = sharedQueries()) {
    const known = new Map(catalog.map((w) => [w.id, w]))
    return Promise.all(items.map((item) => widgetView(ctx, known.get(item.id)!, item, queries)))
  }

  /** Karşılama alanı: bekleyen işlerin sayısı ve kullanıcının yapabildiği hızlı işlemler. Özet, bileşen sayfada olmasa da görünür. */
  async function heroOf(ctx: HttpContext, catalog: readonly CatalogEntry[], queries: QueryBus) {
    const userId = userOf(ctx)
    const counted = await Promise.all(
      catalog
        .filter((w) => w.brief)
        .map(async (entry) => {
          const { kind, content, error } = await widgetView(ctx, entry, itemOf(entry), queries)
          if (error) return undefined
          const { items, value, href } = content as Partial<ListWidget & StatWidget>
          const count = kind === 'list' ? (items ?? []).filter((i) => i.late).length : Number(value)
          return count > 0 ? { count, label: entry.brief!, icon: entry.icon, href, late: kind === 'list' } : undefined
        })
    )
    const actions = []
    for (const a of atlas.container.resolve(RuntimeTokens.Presentation).quickActions()) {
      if (actions.length === MAX_ACTIONS) break
      if (atlas.modules().isAvailable(a.owner) && (await can(ctx, a.permission))) actions.push({ ...a, label: __(a.label) })
    }
    return {
      ...greeting(new Date()),
      brief: counted.filter((b) => b !== undefined),
      unread: userId ? await atlas.container.resolve(ServicesTokens.Notifications).unreadCount(userId) : 0,
      actions: userId ? actions : [],
    }
  }

  /** Kısayol olabilecek sayfalar: menünün uç öğeleri */
  async function pagesOf(ctx: HttpContext): Promise<HomePage[]> {
    const menus = await menusFor(atlas.container.resolve(RuntimeTokens.Presentation).navigation(), ctx.atlas.principal, atlas.container.resolve(SecurityTokens.Authorizer), ctx.atlas.companyId)
    const pages = new Map<string, HomePage>()
    for (const module of menus) {
      const leaves = (m: ShellMenu): ShellMenu[] => (m.children.length ? m.children.flatMap(leaves) : [m])
      const icons = new Map(flattenMenusForSearch([module]).map((m) => [m.id, m.icon]))
      for (const m of leaves(module)) if (!pages.has(m.route)) pages.set(m.route, { title: m.name, href: m.route, icon: icons.get(m.id) ?? 'ti ti-apps', module: module.name })
    }
    return [...pages.values()]
  }

  function signedIn(ctx: HttpContext): string {
    const userId = userOf(ctx)
    if (!userId) throw new AuthenticationError(__('Ana sayfayı düzenlemek için oturum açmanız ve bir şirkette çalışmanız gerekiyor.'))
    return userId
  }

  router
    .get('/', async (ctx) => {
      if (!ctx.atlas.principal) return ctx.view.render('pages/home', { signedIn: false, devLogin: atlas.config.devLogin, passwordReset: ctx.request.qs().password === 'reset' })
      const catalog = await catalogOf(ctx)
      const { items } = await layoutOf(ctx, catalog)
      const queries = sharedQueries()
      return ctx.view.render('pages/home', {
        signedIn: true,
        devLogin: false,
        widgets: await widgetsOf(ctx, catalog, items, queries),
        hero: await heroOf(ctx, catalog, queries),
        canEdit: !!userOf(ctx),
        saved: { own: __('Ana sayfanız kaydedildi.'), company: __('Düzen şirketin varsayılan ana sayfası yapıldı.'), reset: __('Ana sayfanız varsayılan düzene döndü.') }[String(ctx.request.qs().saved)] ?? '',
      })
    })
    .as('home')

  router
    .get('/home/edit', async (ctx) => {
      signedIn(ctx)
      const catalog = await catalogOf(ctx)
      const { items, own } = await layoutOf(ctx, catalog)
      return ctx.view.render('pages/home_edit', {
        widgets: await widgetsOf(ctx, catalog, items),
        own,
        canCompany: await can(ctx, COMPANY_PERMISSION),
        groups: [...Map.groupBy(catalog, (w) => w.group)].map(([name, list]) => ({ name, items: list.map(({ id, title, description, icon }) => ({ id, title, description, icon })) })),
        pages: [...Map.groupBy(await pagesOf(ctx), (p) => p.module)].map(([name, list]) => ({ name, items: list })),
        limits: { widgets: MAX_WIDGETS, links: MAX_LINKS },
      })
    })
    .as('home.edit')

  router
    .get('/home/widget', async (ctx) => {
      signedIn(ctx)
      const query = ctx.request.qs()
      const entry = (await catalogOf(ctx)).find((w) => w.id === String(query.id ?? ''))
      if (!entry) throw new NotFoundError(__('Bileşen bulunamadı.'))
      const item = itemOf(entry, { size: query.size, rows: query.rows, links: [query.links ?? []].flat() })
      return ctx.view.render('pages/home_widget', { widget: await widgetView(ctx, entry, item, atlas.bus()) })
    })
    .as('home.widget')

  router
    .post('/home', async (ctx) => {
      const userId = signedIn(ctx)
      const company = ctx.request.input('scope') === 'company'
      if (company && !(await can(ctx, COMPANY_PERMISSION))) throw new AuthorizationError(__('Şirketin ana sayfasını yalnızca şirket ayarlarını yönetenler değiştirebilir.'))
      const items = parseLayout(String(ctx.request.input('layout') ?? ''), await catalogOf(ctx))
      const listKey = company ? COMPANY_LAYOUT : OWN_LAYOUT
      const existing = (await views().list(listKey)).find((v) => v.ownerId === userId)
      await views().save({ listKey, name: __('Ana sayfa'), state: { items }, shared: company, isDefault: !company, ...(existing ? { id: existing.id } : {}) })
      return ctx.response.redirect().status(303).toPath(`/?saved=${company ? 'company' : 'own'}`)
    })
    .as('home.save')

  router
    .post('/home/reset', async (ctx) => {
      const userId = signedIn(ctx)
      for (const view of await views().list(OWN_LAYOUT)) if (view.ownerId === userId) await views().remove(view.id)
      return ctx.response.redirect().status(303).toPath('/?saved=reset')
    })
    .as('home.reset')
}
