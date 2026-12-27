/**
 * Dil desteği (ADR-0064). Kaynak metin Türkçedir ve çeviri anahtarıdır; çevirisi bulunmayan metin
 * olduğu gibi görünür. Katalog ve etkin dil dışarıdan bağlanır (`installTranslator`), bu dosya saf kalır.
 *
 *   __('Kaydet')                             isteğin dilinde metin
 *   __('{count} kayıt silindi.', { count })  yer tutuculu metin
 *   translated({ draft: 'Taslak' })          modül düzeyindeki sabit: metin okunduğu anda çevrilir
 *   sourceText('Kapatıldı: {no}', { no })    saklanacak metin: kaynak dilde yazılır, gösterilirken `translateStored`
 */
export const SOURCE_LOCALE = 'tr'

export type TextParams = Readonly<Record<string, unknown>>

export interface Translator {
  /** İsteğin dili; istek dışında varsayılan dil */
  locale(): string
  /** Metnin o dildeki çevirisi; yoksa undefined */
  lookup(locale: string, source: string): string | undefined
  /** Değerleri yerine konmuş, saklanmış metnin çevirisi; tanınmazsa undefined */
  match(locale: string, text: string): string | undefined
}

// Test çalıştırıcısı bu dosyanın ikinci bir kopyasını yükleyebilir; çevirmen süreç genelinde tektir.
const KEY = Symbol.for('atlas.i18n.translator')
const store = globalThis as unknown as Record<symbol, Translator | undefined>

export function installTranslator(translator: Translator | undefined): void {
  store[KEY] = translator
}

/** Etkin dil ('tr', 'en'). */
export const currentLocale = (): string => store[KEY]?.locale() ?? SOURCE_LOCALE

/** Ay ve gün adlarının yazıldığı bölge; İngilizcede de gün aydan önce gelir. */
export const dateLocale = (): string => ({ tr: 'tr-TR', en: 'en-GB' })[currentLocale()] ?? currentLocale()

/** Tablo başlığı ve hücre değeri iki dilde de tanınsın: kaynak metin ve isteğin dilindeki karşılığı */
export const spellings = (source: string): readonly string[] => [...new Set([source, lookup(source)])].map((s) => s.toLocaleLowerCase('tr'))

export function interpolate(text: string, params?: TextParams): string {
  if (!params) return text
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name] ?? '') : whole
  )
}

function lookup(source: string): string {
  const translator = store[KEY]
  if (!translator) return source
  const locale = translator.locale()
  return locale === SOURCE_LOCALE ? source : (translator.lookup(locale, source) ?? source)
}

export const __ = (source: string, params?: TextParams): string => interpolate(lookup(source), params)

/** Kaynak dilde kalır; yalnızca çeviri aracına metnin çevrileceğini söyler. */
export const sourceText = (source: string, params?: TextParams): string => interpolate(source, params)

/** `sourceText` ile yazılmış metni okuyanın dilinde gösterir. */
export function translateStored(text: string): string {
  const translator = store[KEY]
  if (!translator || !text) return text
  const locale = translator.locale()
  if (locale === SOURCE_LOCALE) return text
  return translator.lookup(locale, text) ?? translator.match(locale, text) ?? text
}

/** Metin olabilecek değer: büyük harf, Türkçe harf ya da boşluk içerir (kodlar ve ikon adları içermez). */
const TEXTUAL = /[A-ZÇĞİÖŞÜçğıöşü]|\p{L}{2,}\s|\s\p{L}{2,}/u

/**
 * Modül yüklenirken kurulan sabitler isteğin dilini bilemez. Nesnedeki metinler okunduğu anda çevrilir;
 * şekli, anahtarları ve tipi değişmez.
 */
export function translated<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  const proto = Object.getPrototypeOf(value) as unknown
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value
  const out = (Array.isArray(value) ? [] : {}) as Record<string, unknown>
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    if (Array.isArray(value) && key === 'length') continue
    if (!('value' in descriptor)) Object.defineProperty(out, key, descriptor)
    else if (typeof descriptor.value === 'string' && TEXTUAL.test(descriptor.value)) {
      const source = descriptor.value
      Object.defineProperty(out, key, { get: () => lookup(source), enumerable: true, configurable: true })
    } else out[key] = translated(descriptor.value as unknown)
  }
  return out as T
}
