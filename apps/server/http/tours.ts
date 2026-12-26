/**
 * Sayfa tanıtım turu (ADR-0062). Yerleşim her sayfada `pageTour()` ile turun verisini alır; tarayıcı
 * (packages/ui js/modules/page_tour.js) turu bu veriden ve ekrandaki ortak parçalardan kurar.
 *
 *   POST /tours/seen   items=page:sales.orders.index,part:filter   gösterilen adımlar bir daha kendiliğinden açılmaz
 *   POST /tours/auto   on=1|0                                      turların kendiliğinden başlaması
 */
import { readFileSync } from 'node:fs'
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, ValidationError } from '@atlas/kernel'
import { readTours, TOUR_PARTS, type ModuleTours, type TourStep } from '@atlas/sdk'
import { RuntimeTokens, type RegisteredRoute } from '@atlas/core-runtime'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { BUILDER_MENU, type ShellMenu } from './shell.ts'

const BUILDER = 'dev.builder'
const MAX_ITEMS = 60

const hostTours = (file: string): ModuleTours => readTours(JSON.parse(readFileSync(new URL(`../resources/tours/${file}.json`, import.meta.url), 'utf8')))
/** Platformun kendi sayfaları; anahtar tam route adıdır */
const PLATFORM = hostTours('platform')
const BUILDER_TOURS = hostTours('builder')

export type PageKind = 'workspace' | 'list' | 'new' | 'record' | 'delete' | 'report' | 'page'

export function kindOf(route: RegisteredRoute): PageKind {
  const { name } = route.definition
  if (route.path === `/${route.owner}/workspace`) return 'workspace'
  if (/\.(new|create)$/.test(name)) return 'new'
  if (name.endsWith('.delete')) return 'delete'
  if (route.definition.record || (name.endsWith('.show') && route.path.includes('/:'))) return 'record'
  if (/^reports?\.|\.report-/.test(name)) return 'report'
  return route.definition.list || name.endsWith('.index') ? 'list' : 'page'
}

/** Modülün metin vermediği sayfa */
const GENERIC: Record<PageKind, (title: string) => string> = {
  workspace: () => 'Modülün başlangıç sayfası: özet sayılar, bekleyen işler ve sık kullanılan sayfalar burada durur.',
  list: (title) => `${title} burada listelenir. Bir satırı açınca kaydın kendi sayfasına gidersiniz.`,
  new: () => 'Yeni kaydı bu formla açarsınız. Yıldızlı alanlar zorunludur; kaydedene kadar hiçbir şey yazılmaz.',
  record: () => 'Kaydın bütün bilgileri bu sayfadadır. Alanları değiştirip kaydedebilir, diğer işlemleri üstteki düğmelerle yapabilirsiniz.',
  delete: () => 'Kayıt silinmeden önceki son onay sayfasıdır.',
  report: (title) => `${title} raporu. Dönemi ya da süzgeci değiştirince sonuç yeniden hesaplanır.`,
  page: () => 'Bu sayfadaki bölümleri sırayla gösterelim.',
}
/** Bu sayfaların ortak metni de ilk açılışta gösterilir; form ve kayıt sayfalarında yalnızca yeni parçalar anlatılır. */
const INTRODUCED: ReadonlySet<PageKind> = new Set(['workspace', 'list', 'report'])

export interface PageTourData {
  readonly page: string
  /** Menüdeki ad; yoksa tarayıcı sayfa başlığını kullanır */
  readonly title: string
  readonly text: string
  /** Sayfa metni ilk açılışta kendiliğinden gösterilsin mi */
  readonly introduce: boolean
  readonly steps: readonly TourStep[]
  readonly module: { readonly id: string; readonly name: string; readonly text: string } | null
  /** Modülün başlangıç sayfası: tur düğmeyle açılınca modül de yeniden tanıtılır */
  readonly root: boolean
  readonly seen: readonly string[]
  /** Kullanıcının tercihi */
  readonly enabled: boolean
  /** Bu sayfada tur kendiliğinden başlayabilir mi */
  readonly auto: boolean
}

const flatten = (menus: readonly ShellMenu[]): ShellMenu[] => menus.flatMap((m) => [m, ...flatten(m.children)])
const leaves = (menus: readonly ShellMenu[]) => flatten(menus).filter((m) => !m.children.length)

interface Described extends Pick<PageTourData, 'title' | 'text' | 'introduce' | 'steps' | 'module' | 'root'> {
  readonly allowed: boolean
}

function describe(name: string, path: string, menus: readonly ShellMenu[]): Described {
  const presentation = atlasApplication().container.resolve(RuntimeTokens.Presentation)
  const route = presentation.route(name)
  const title = name === 'home' ? 'Ana sayfa' : (leaves(menus).find((m) => m.route === path)?.name ?? '')
  if (!route) {
    const builder = name === BUILDER || name.startsWith(`${BUILDER}.`)
    const page = (builder ? BUILDER_TOURS : PLATFORM).pages[name]
    return {
      title,
      text: page?.text ?? GENERIC.page(''),
      introduce: Boolean(page?.text),
      steps: page?.steps ?? [],
      module: builder && BUILDER_TOURS.module ? { id: BUILDER_MENU.module, name: BUILDER_MENU.name, text: BUILDER_TOURS.module } : null,
      root: name === BUILDER,
      allowed: page?.auto !== false,
    }
  }
  const tours = presentation.tours(route.owner)
  const page = tours?.pages[route.definition.name]
  const kind = kindOf(route)
  const module = menus.find((m) => m.module === route.owner)
  return {
    // Başlangıç sayfası menüde modülün adını taşır; ad modülün kendi tanıtımında geçer.
    title: kind === 'workspace' ? 'Çalışma alanı' : title,
    root: kind === 'workspace',
    text: page?.text ?? GENERIC[kind](title || 'Kayıtlar'),
    introduce: Boolean(page?.text) || INTRODUCED.has(kind),
    steps: page?.steps ?? [],
    module: tours?.module && module ? { id: route.owner, name: module.name, text: tours.module } : null,
    allowed: page?.auto !== false,
  }
}

/** Yerleşimin tur verisi; oturum yoksa ya da veri okunamazsa null (tur sayfanın açılmasını engellemez). */
export async function pageTourOf(ctx: HttpContext, menus: readonly ShellMenu[]): Promise<PageTourData | null> {
  const name = ctx.route?.name
  if (!name || !ctx.atlas.principal?.userId) return null
  const atlas = atlasApplication()
  try {
    const { allowed, ...found } = describe(name, ctx.route!.pattern, menus)
    const { auto, seen } = await atlas.container.resolve(ServicesTokens.Tours).state([`page:${name}`, ...(found.module ? [`module:${found.module.id}`] : [])])
    // Hatayla dönen form ve hata sayfası kullanıcının işini böler; tur orada kendiliğinden başlamaz.
    const calm = ctx.request.method() === 'GET' && ctx.response.getStatus() < 400
    return { page: name, ...found, seen: [...seen], enabled: auto, auto: auto && allowed && calm }
  } catch (error) {
    atlas.logger.error('tanıtım turu okunamadı', { page: name, error })
    return null
  }
}

/** Yalnızca var olan sayfa, modül ve parçalar yazılır; tablo kullanıcı başına sayfa sayısıyla sınırlı kalır. */
function readItems(value: unknown): string[] {
  const items = (typeof value === 'string' ? value : '').split(',').filter(Boolean)
  const presentation = atlasApplication().container.resolve(RuntimeTokens.Presentation)
  const known = (item: string) => {
    const [kind, name = ''] = item.split(':')
    if (kind === 'part') return Object.hasOwn(TOUR_PARTS, name)
    if (kind === 'module') return name === BUILDER_MENU.module || presentation.tours(name) !== undefined
    return kind === 'page' && (presentation.route(name) !== undefined || router.has(name))
  }
  if (items.length > MAX_ITEMS || !items.every(known)) throw new ValidationError('Tanıtım adımı tanınmıyor.')
  return items
}

export function registerTourRoutes(): void {
  const tours = (ctx: HttpContext) => {
    if (!ctx.atlas.principal?.userId) throw new AuthenticationError('Bu işlem için oturum açmanız gerekiyor.')
    return atlasApplication().container.resolve(ServicesTokens.Tours)
  }
  router
    .post('/tours/seen', async (ctx) => {
      await tours(ctx).markSeen(readItems(ctx.request.input('items')))
      return ctx.response.status(204).send('')
    })
    .as('tours.seen')
  router
    .post('/tours/auto', async (ctx) => {
      await tours(ctx).setAuto(ctx.request.input('on') === '1')
      return ctx.response.status(204).send('')
    })
    .as('tours.auto')
}
