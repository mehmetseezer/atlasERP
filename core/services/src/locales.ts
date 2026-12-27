import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuthorizationError, SOURCE_LOCALE, ValidationError, __, type Translator } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

export type CatalogEntries = Readonly<Record<string, string>>

const LOCALE_FILE = /^([a-z]{2})\.json$/

interface Pattern {
  readonly expression: RegExp
  readonly names: readonly string[]
  readonly target: string
  /** Sabit harf sayısı: en belirgin kalıp önce denenir */
  readonly weight: number
}

/**
 * Çeviri kataloğu (ADR-0064): `<klasör>/i18n/<dil>.json` dosyaları, kaynak metin → çeviri. Bütün kaynaklar tek ad
 * alanındadır; platformun çevirisi modülünkinden önce gelir, böylece "Kaydet" her ekranda aynı çevrilir.
 */
export class TranslationCatalog {
  /** sahip → dil → metinler; platform ilk sırada durur */
  readonly #sources = new Map<string, Map<string, CatalogEntries>>()
  readonly #merged = new Map<string, Map<string, string>>()
  readonly #patterns = new Map<string, Map<string, Pattern[]>>()

  /** Klasördeki bütün dilleri ekler; klasör yoksa bir şey yapmaz. */
  load(owner: string, dir: string): void {
    if (!existsSync(dir)) return
    for (const file of readdirSync(dir)) {
      const locale = LOCALE_FILE.exec(file)?.[1]
      if (!locale) continue
      let entries: unknown
      try {
        entries = JSON.parse(readFileSync(join(dir, file), 'utf8'))
      } catch (error) {
        throw new ValidationError(__('{owner}: i18n/{file} okunamadı. {message}', { owner, file, message: (error as Error).message }))
      }
      this.add(owner, locale, readCatalog(entries, `${owner}: i18n/${file}`))
    }
  }

  add(owner: string, locale: string, entries: CatalogEntries): void {
    const locales = this.#sources.get(owner) ?? new Map<string, CatalogEntries>()
    locales.set(locale, { ...locales.get(locale), ...entries })
    this.#sources.set(owner, locales)
    this.#merged.clear()
    this.#patterns.clear()
  }

  removeOwner(owner: string): void {
    if (!this.#sources.delete(owner)) return
    this.#merged.clear()
    this.#patterns.clear()
  }

  /** Kullanılabilen diller; kaynak dil ilk sıradadır. */
  locales(): string[] {
    const found = new Set([...this.#sources.values()].flatMap((l) => [...l.keys()]))
    found.delete(SOURCE_LOCALE)
    return [SOURCE_LOCALE, ...[...found].sort()]
  }

  entries(locale: string): ReadonlyMap<string, string> {
    let all = this.#merged.get(locale)
    if (!all) {
      all = new Map()
      for (const locales of this.#sources.values())
        for (const [source, target] of Object.entries(locales.get(locale) ?? {})) if (target && !all.has(source)) all.set(source, target)
      this.#merged.set(locale, all)
    }
    return all
  }

  lookup(locale: string, source: string): string | undefined {
    return this.entries(locale).get(source)
  }

  /** `{no} numaralı fiş açıldı` kalıbından, değerleri konmuş metnin çevirisi */
  match(locale: string, text: string): string | undefined {
    const index = this.#index(locale)
    // Kalıplar ilk ya da son üç harfine göre kümelenir; yalnızca uyabilecek olanlar denenir.
    const candidates = [...(index.get(`^${text.slice(0, 3)}`) ?? []), ...(index.get(`$${text.slice(-3)}`) ?? []), ...(index.get('') ?? [])]
    for (const p of candidates.sort((a, b) => b.weight - a.weight)) {
      const found = p.expression.exec(text)
      if (!found) continue
      const values = new Map(p.names.map((name, i) => [name, found[i + 1]!]))
      return p.target.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => {
        const value = values.get(name)
        return value === undefined ? whole : (this.lookup(locale, value) ?? this.match(locale, value) ?? value)
      })
    }
    return undefined
  }

  #index(locale: string): Map<string, Pattern[]> {
    let index = this.#patterns.get(locale)
    if (index) return index
    index = new Map()
    for (const [source, target] of this.entries(locale)) {
      const parts = source.split(/\{([A-Za-z0-9_]+)\}/)
      const fixed = parts.filter((_, i) => i % 2 === 0)
      const weight = fixed.join('').replace(/[^\p{L}]/gu, '').length
      // Sabit kısmı kısa olan kalıp ("{a} {b}") kullanıcının yazdığı metne de uyar; denenmez.
      if (parts.length < 3 || weight < 6) continue
      const body = parts.map((part, i) => (i % 2 ? '([\\s\\S]*?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')
      const pattern: Pattern = { expression: new RegExp(`^${body}$`), names: parts.filter((_, i) => i % 2 === 1), target, weight }
      const [first, last] = [fixed[0]!, fixed.at(-1)!]
      const key = first.length >= 3 ? `^${first.slice(0, 3)}` : last.length >= 3 ? `$${last.slice(-3)}` : ''
      index.set(key, [...(index.get(key) ?? []), pattern])
    }
    this.#patterns.set(locale, index)
    return index
  }
}

export function readCatalog(value: unknown, where: string): CatalogEntries {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError(__('{where}: kaynak metin → çeviri nesnesi bekleniyor.', { where }))
  for (const [source, target] of Object.entries(value)) if (typeof target !== 'string') throw new ValidationError(__('{where}: "{source}" çevirisi metin olmalı.', { where, source }))
  return value as CatalogEntries
}

/** Dilin kendi dilindeki adı: `en` → English */
export function localeName(locale: string): string {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

export interface LocaleServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly catalog: TranslationCatalog
  /** Seçimi olmayan kullanıcının dili */
  readonly defaultLocale: string
}

/** Kullanıcının arayüz dili ve `__()` çevirmeni (ADR-0064). Seçim kullanıcıya aittir, şirkete bağlı değildir. */
export class LocaleService {
  readonly #o: LocaleServiceOptions

  constructor(options: LocaleServiceOptions) {
    this.#o = options
  }

  get defaultLocale(): string {
    return this.supported(this.#o.defaultLocale) ?? SOURCE_LOCALE
  }

  /** Bilinen dilin kodu (`en-US` → en); bilinmiyorsa undefined. */
  supported(locale: string | undefined): string | undefined {
    const code = locale?.slice(0, 2).toLowerCase()
    return code && this.#o.catalog.locales().includes(code) ? code : undefined
  }

  choices(): Array<{ readonly code: string; readonly name: string }> {
    return this.#o.catalog.locales().map((code) => ({ code, name: localeName(code) }))
  }

  /** Kullanıcının seçtiği dil; seçmediyse undefined. */
  async chosen(userId: string): Promise<string | undefined> {
    const row = await this.#o.tx.connectionForRead().get<{ locale: string }>('SELECT locale FROM core_user_locales WHERE user_id = ?', [userId])
    return this.supported(row?.locale)
  }

  async localeOf(userId: string): Promise<string> {
    return (await this.chosen(userId)) ?? this.defaultLocale
  }

  /** Oturumdaki kullanıcının dilini kaydeder. */
  async choose(locale: string): Promise<void> {
    const userId = this.#o.context.current()?.principal?.userId
    if (!userId) throw new AuthorizationError(__('Dil yalnızca kullanıcılar için kaydedilir.'))
    const code = this.supported(locale)
    if (!code) throw new ValidationError(__('Bu dil kullanılamıyor.'))
    const now = this.#o.context.now().toISOString()
    await this.#o.tx.transaction(async (uow) => {
      await uow.connection.run(
        'INSERT INTO core_user_locales (user_id, locale, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET locale = excluded.locale, updated_at = excluded.updated_at',
        [userId, code, now]
      )
    })
  }

  /** İşlevi verilen dilde çalıştırır (ör. alıcının dilinde e-posta). */
  run<T>(locale: string, fn: () => T): T {
    return this.#o.context.current() ? this.#o.context.fork({ locale }, fn) : this.#o.context.run({ locale }, fn)
  }

  translator(): Translator {
    const { context, catalog } = this.#o
    return {
      // Arka plan işinde ve açılışta istek yoktur: varsayılan dil geçerlidir.
      locale: () => context.current()?.locale.slice(0, 2) ?? this.defaultLocale,
      lookup: (locale, source) => catalog.lookup(locale, source),
      match: (locale, text) => catalog.match(locale, text),
    }
  }
}
