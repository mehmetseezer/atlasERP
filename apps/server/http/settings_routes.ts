/**
 * Hesap · Ayarlarım (ADR-0065): kullanıcının dili, sayı ve tarih biçimi, görünümü ve listeleri. Bildirim, parola ve API
 * anahtarı sayfaları aynı başlığın sekmeleridir.
 *
 *   GET  /account/settings      form
 *   POST /account/settings      formdaki bütün tercihler
 *   POST /account/preferences   menüdeki tema düğmesi: yalnızca gönderilen tercih, yanıtı boş
 */
import router from '@adonisjs/core/services/router'
import type { Edge } from 'edge.js'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, DATE_FORMATS, NUMBER_FORMATS, PAGE_SIZES, __, amountText, currentLocale, dateFormat, dateText, dateTimeText, decimalText, numberLocale, pageSize, type DateFormat } from '@atlas/kernel'
import { PREFERENCE_KEYS, ServicesTokens, type UserPreferences } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { rememberLocale } from './locale_routes.ts'

const TABS = [
  { id: 'settings', path: '/account/settings', label: () => __('Genel') },
  { id: 'notifications', path: '/account/notifications', label: () => __('Bildirimler') },
  { id: 'password', path: '/account/password', label: () => __('Parola') },
  { id: 'api-tokens', path: '/account/api-tokens', label: () => __('API anahtarları') },
]

const PLACEHOLDERS: Record<DateFormat, () => string> = { 'dmy.': () => __('GG.AA.YYYY'), 'dmy/': () => __('GG/AA/YYYY'), 'mdy/': () => __('AA/GG/YYYY'), 'ymd-': () => __('YYYY-AA-GG') }

/** Şablonların biçim işlevleri; `displayFormat` tarayıcı kodunun okuduğu etikete yazılır. */
export const DISPLAY_GLOBALS = {
  numberLocale,
  amountText,
  decimalText,
  dateText,
  dateTimeText,
  datePlaceholder: () => PLACEHOLDERS[dateFormat()](),
  displayFormat: () => ({ number: numberLocale(), date: dateFormat() }),
}

export function registerSettingsGlobals(edge: Edge): void {
  edge.global('accountTabs', (active: string) => TABS.map((t) => ({ label: t.label(), href: t.path, active: t.id === active })))
}

const SAMPLE = 1234.56
const sampleDay = () => `${new Date().getFullYear()}-12-31`

/** Seçilmemiş biçim dile uyar; seçenek o anki örneğini gösterir. */
function choices(chosen: UserPreferences) {
  const { numberFormat, dateFormat: day, pageSize: size, ...rest } = chosen
  const { container, context } = atlasApplication()
  // Tercihsiz hâli, dilin kendi biçimidir.
  const automatic = context.fork({ display: undefined }, () => ({ number: SAMPLE.toLocaleString(numberLocale()), date: dateText(sampleDay(), dateFormat()), rows: pageSize() }))
  return {
    values: { ...rest, locale: currentLocale(), numberFormat, dateFormat: day, pageSize: size },
    locales: container.resolve(ServicesTokens.Locales).choices().map((c) => ({ value: c.code, label: c.name })),
    numbers: [{ value: '', label: __('Dile göre ({example})', { example: automatic.number }) }, ...Object.entries(NUMBER_FORMATS).map(([value, region]) => ({ value, label: SAMPLE.toLocaleString(region) }))],
    dates: [{ value: '', label: __('Dile göre ({example})', { example: automatic.date }) }, ...Object.keys(DATE_FORMATS).map((value) => ({ value, label: dateText(sampleDay(), value as DateFormat) }))],
    sizes: [{ value: '', label: __('Varsayılan ({example})', { example: automatic.rows }) }, ...PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))],
  }
}

/** Sayfanın verisi; profil resmi reddedilince sayfa nedeniyle yeniden çizilir. */
export const settingsPage = (ctx: HttpContext, photoError?: string) => ({ saved: ctx.request.qs().saved === '1', photoError, ...choices(ctx.atlas.preferences) })

/** Gönderilen tercihler; formda olmayan tercih değişmez. Gövde çözümleyici boş alanı null yapar: seçim kaldırılmıştır. */
function submitted(ctx: HttpContext): UserPreferences {
  const body = ctx.request.body()
  return Object.fromEntries(PREFERENCE_KEYS.flatMap((key) => (body[key] === undefined ? [] : [[key, String(body[key] ?? '').slice(0, 20)]])))
}

async function save(ctx: HttpContext): Promise<void> {
  const changes = submitted(ctx)
  await atlasApplication().container.resolve(ServicesTokens.Preferences).save(changes)
  if (changes.locale) rememberLocale(ctx, changes.locale)
}

export function registerSettingsRoutes(): void {
  router
    .get('/account/settings', async (ctx) => {
      if (!ctx.atlas.principal?.userId) return ctx.response.redirect().toPath('/')
      return ctx.view.render('pages/account/settings', settingsPage(ctx))
    })
    .as('account.settings')

  router
    .post('/account/settings', async (ctx) => {
      if (!ctx.atlas.principal?.userId) return ctx.response.redirect().status(303).toPath('/')
      await save(ctx)
      return ctx.response.redirect().status(303).toPath('/account/settings?saved=1')
    })
    .as('account.settings.save')

  router
    .post('/account/preferences', async (ctx) => {
      if (!ctx.atlas.principal?.userId) throw new AuthenticationError(__('Bu işlem için oturum açmanız gerekiyor.'))
      await save(ctx)
      return ctx.response.status(204).send('')
    })
    .as('account.preferences')
}
