/**
 * Sayfa tanıtım turu (ADR-0062). Yerleşim her sayfada `pageTour()` ile turun verisini alır; tarayıcı
 * (packages/ui js/modules/page_tour.js) turu bu veriden ve ekrandaki ortak parçalardan kurar.
 *
 * Tur kendiliğinden yalnızca ana sayfada ve kullanıcı başına bir kez başlar; `POST /tours/seen` başladığını kaydeder.
 */
import { readFileSync } from 'node:fs'
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, __ } from '@atlas/kernel'
import { readTours, type ModuleTours, type TourStep } from '@atlas/sdk'
import { RuntimeTokens, type RegisteredRoute } from '@atlas/core-runtime'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { builderMenu, type ShellMenu } from './shell.ts'

const BUILDER = 'dev.builder'
const HOME = 'home'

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
  workspace: () => __('Modülün başlangıç sayfası: özet sayılar, bekleyen işler ve sık kullanılan sayfalar burada durur.'),
  list: (title) => __('{title} burada listelenir. Bir satırı açınca kaydın kendi sayfasına gidersiniz.', { title }),
  new: () => __('Yeni kaydı bu formla açarsınız. Yıldızlı alanlar zorunludur; kaydedene kadar hiçbir şey yazılmaz.'),
  record: () => __('Kaydın bütün bilgileri bu sayfadadır. Alanları değiştirip kaydedebilir, diğer işlemleri üstteki düğmelerle yapabilirsiniz.'),
  delete: () => __('Kayıt silinmeden önceki son onay sayfasıdır.'),
  report: (title) => __('{title} raporu. Dönemi ya da süzgeci değiştirince sonuç yeniden hesaplanır.', { title }),
  page: () => __('Bu sayfadaki bölümleri sırayla gösterelim.'),
}

/** Tur metinleri dosyada kaynak dildedir. */
const localized = (steps: readonly TourStep[] = []): TourStep[] =>
  steps.map((s) => ({ ...s, title: __(s.title), text: __(s.text) }))

export interface PageTourData {
  readonly page: string
  /** Menüdeki ad; yoksa tarayıcı sayfa başlığını kullanır */
  readonly title: string
  readonly text: string
  readonly steps: readonly TourStep[]
  /** Yalnızca modülün başlangıç sayfasında: tur modülün tanıtımıyla başlar */
  readonly module: { readonly name: string; readonly text: string } | null
  /** Tur bu açılışta kendiliğinden başlasın mı */
  readonly auto: boolean
}

const flatten = (menus: readonly ShellMenu[]): ShellMenu[] => menus.flatMap((m) => [m, ...flatten(m.children)])
const leaves = (menus: readonly ShellMenu[]) => flatten(menus).filter((m) => !m.children.length)

function describe(name: string, path: string, menus: readonly ShellMenu[]): Pick<PageTourData, 'title' | 'text' | 'steps' | 'module'> {
  const presentation = atlasApplication().container.resolve(RuntimeTokens.Presentation)
  const route = presentation.route(name)
  const title = name === HOME ? __('Ana sayfa') : (leaves(menus).find((m) => m.route === path)?.name ?? '')
  if (!route) {
    const builder = name === BUILDER || name.startsWith(`${BUILDER}.`)
    const page = (builder ? BUILDER_TOURS : PLATFORM).pages[name]
    return {
      title,
      text: page?.text ? __(page.text) : GENERIC.page(''),
      steps: localized(page?.steps),
      module: name === BUILDER && BUILDER_TOURS.module ? { name: builderMenu().name, text: __(BUILDER_TOURS.module) } : null,
    }
  }
  const tours = presentation.tours(route.owner)
  const page = tours?.pages[route.definition.name]
  const kind = kindOf(route)
  const module = menus.find((m) => m.module === route.owner)
  return {
    // Başlangıç sayfası menüde modülün adını taşır; ad modülün kendi tanıtımında geçer.
    title: kind === 'workspace' ? __('Çalışma alanı') : title,
    text: page?.text ? __(page.text) : GENERIC[kind](title || __('Kayıtlar')),
    steps: localized(page?.steps),
    module: kind === 'workspace' && tours?.module && module ? { name: module.name, text: __(tours.module) } : null,
  }
}

/** Yerleşimin tur verisi; oturum yoksa ya da veri okunamazsa null (tur sayfanın açılmasını engellemez). */
export async function pageTourOf(ctx: HttpContext, menus: readonly ShellMenu[]): Promise<PageTourData | null> {
  const name = ctx.route?.name
  if (!name || !ctx.atlas.principal?.userId) return null
  const atlas = atlasApplication()
  try {
    // Hatayla dönen istek kullanıcının işini böler; tur orada kendiliğinden başlamaz.
    const calm = ctx.request.method() === 'GET' && ctx.response.getStatus() < 400
    const auto = name === HOME && calm && !(await atlas.container.resolve(ServicesTokens.Tours).introduced())
    return { page: name, ...describe(name, ctx.route!.pattern, menus), auto }
  } catch (error) {
    atlas.logger.error('tanıtım turu okunamadı', { page: name, error })
    return null
  }
}

export function registerTourRoutes(): void {
  router
    .post('/tours/seen', async (ctx) => {
      if (!ctx.atlas.principal?.userId) throw new AuthenticationError(__('Bu işlem için oturum açmanız gerekiyor.'))
      await atlasApplication().container.resolve(ServicesTokens.Tours).markIntroduced()
      return ctx.response.status(204).send('')
    })
    .as('tours.seen')
}
