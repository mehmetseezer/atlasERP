/**
 * Arayüz dili (ADR-0064).
 *
 *   POST /account/locale     kullanıcının dilini kaydeder; oturum yoksa yalnızca tarayıcıda tutar
 *   GET  /i18n/:file         tarayıcı metinlerinin kataloğu (`en.js`); yerleşim dil Türkçe değilse yükler
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import router from '@adonisjs/core/services/router'
import type { Edge } from 'edge.js'
import type { HttpContext } from '@adonisjs/core/http'
import { SOURCE_LOCALE, currentLocale } from '@atlas/kernel'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { LOCALE_COOKIE } from './middleware/request_context_middleware.ts'

/** Tarayıcı kodundaki kaynak metinler; `npm run i18n:sync` üretir. */
const BROWSER_TEXTS = new URL('../../../packages/ui/i18n/browser.json', import.meta.url)

interface BrowserCatalog {
  readonly body: string
  readonly version: string
}
const built = new Map<string, BrowserCatalog>()

function browserCatalog(locale: string): BrowserCatalog {
  let catalog = built.get(locale)
  if (!catalog) {
    const translations = atlasApplication().container.resolve(ServicesTokens.Translations)
    const sources = existsSync(BROWSER_TEXTS) ? (JSON.parse(readFileSync(BROWSER_TEXTS, 'utf8')) as string[]) : []
    const texts = Object.fromEntries(sources.flatMap((s) => (translations.lookup(locale, s) === undefined ? [] : [[s, translations.lookup(locale, s)]])))
    const body = `globalThis.__atlasI18n=${JSON.stringify(texts)};`
    catalog = { body, version: createHash('sha256').update(body).digest('hex').slice(0, 12) }
    built.set(locale, catalog)
  }
  return catalog
}

/** Yerleşimin yükleyeceği katalog adresi; kaynak dilde katalog gerekmez. */
const catalogUrl = (): string => {
  const locale = currentLocale()
  return locale === SOURCE_LOCALE ? '' : `/i18n/${locale}.js?v=${browserCatalog(locale).version}`
}

export function registerLocaleGlobals(edge: Edge): void {
  edge.global('browserCatalogUrl', catalogUrl)
}

/** Dil bu tarayıcının giriş ekranında da geçerli olur. */
export const rememberLocale = (ctx: HttpContext, locale: string): void =>
  void ctx.response.plainCookie(LOCALE_COOKIE, locale, { maxAge: 365 * 24 * 60 * 60, httpOnly: true, sameSite: 'lax', path: '/' })

/** Dilin değiştirildiği sayfa; yalnızca bu sitenin açılabilen sayfasına dönülür. */
function previousPage(ctx: HttpContext): string {
  try {
    const url = new URL(ctx.request.header('referer') ?? '')
    if (url.host === ctx.request.host() && !url.pathname.startsWith('//') && router.match(url.pathname, 'GET', false)) return url.pathname + url.search
  } catch {
    // Başlık yok ya da bozuk: ana sayfaya dönülür.
  }
  return '/'
}

export function registerLocaleRoutes(): void {
  const { container } = atlasApplication()
  const locales = container.resolve(ServicesTokens.Locales)

  router
    .post('/account/locale', async (ctx) => {
      const locale = locales.supported(String(ctx.request.input('locale') ?? ''))
      if (locale) {
        if (ctx.atlas.principal?.userId) await container.resolve(ServicesTokens.Preferences).save({ locale })
        rememberLocale(ctx, locale)
      }
      return ctx.response.redirect().status(303).toPath(previousPage(ctx))
    })
    .as('account.locale')

  router
    .get('/i18n/:file', async ({ params, response }) => {
      const locale = /^([a-z]{2})\.js$/.exec(String(params.file))?.[1]
      if (!locale || locale === SOURCE_LOCALE || !locales.supported(locale)) return response.status(404).send('')
      response.header('Content-Type', 'text/javascript; charset=utf-8')
      // Adres içeriğin özetini taşır; içerik değişince adres değişir.
      response.header('Cache-Control', 'public, max-age=31536000, immutable')
      return response.send(browserCatalog(locale).body)
    })
    .as('i18n.catalog')
}
