/**
 * Üretilen modülün çevirileri (ADR-0064). Modül Oluşturucu'nun yazdığı cümleler kayıt ve alan adlarından türer:
 * "Yeni cihaz kaydı aç". Cümle kitabı (`packages/cli/i18n/<dil>.json`) bu kalıpların karşılığını taşır; adın çevirisi
 * ("Cihaz" → "Device") bir kez yazılınca türeyen cümleler kendiliğinden çevrilir.
 *
 *   "Yeni {label} kaydı aç": "Create {label} records"     {label}: kendisi de çevrilmesi gereken ad
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { lowerFirst, upperFirst } from '../naming.ts'

const BOOK = fileURLToPath(new URL('../../i18n', import.meta.url))
const SLOT = /\{(label|plural|field|field2|state|transition|module)\}/

interface Phrase {
  /** İlk ad en az `least` harf olacak biçimde eşleyen ifade */
  readonly expression: (least: number) => RegExp
  readonly slots: readonly string[]
  readonly target: string
}
export interface PhraseBook {
  readonly texts: Readonly<Record<string, string>>
  readonly phrases: readonly Phrase[]
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const books = new Map<string, PhraseBook>()

export function phraseBook(locale: string): PhraseBook {
  let book = books.get(locale)
  if (book) return book
  const path = join(BOOK, `${locale}.json`)
  const entries = existsSync(path) ? Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : []
  const fixed = (source: string) => source.split(new RegExp(SLOT, 'g')).filter((_, i) => i % 2 === 0).join('').length
  book = {
    texts: Object.fromEntries(entries.filter(([source]) => !SLOT.test(source))),
    phrases: entries
      .filter(([source]) => SLOT.test(source))
      // Sabit kısmı uzun olan kalıp önce denenir.
      .sort(([a], [b]) => fixed(b) - fixed(a))
      .map(([source, target]) => {
        const parts = source.split(new RegExp(SLOT, 'g'))
        const expression = (least: number) => new RegExp(`^${parts.map((p, i) => (i % 2 ? (i === 1 ? `(.{${least},}?)` : '(.+?)') : escaped(p))).join('')}$`, 'u')
        return { expression, slots: parts.filter((_, i) => i % 2 === 1), target }
      }),
  }
  books.set(locale, book)
  return book
}

/** Ad, cümle başında ve ": " ardında büyük, cümle içinde küçük harfle başlar. */
function placed(target: string, values: ReadonlyMap<string, string>): string {
  return target.replace(new RegExp(SLOT, 'g'), (whole, name: string, at: number) => {
    const value = values.get(name)
    if (value === undefined) return whole
    if (/^\p{Lu}{2}/u.test(value)) return value
    const leads = at === 0 || target.slice(0, at).endsWith(': ')
    return (leads ? value.charAt(0).toUpperCase() : value.charAt(0).toLowerCase()) + value.slice(1)
  })
}

/**
 * Metnin önerilen çevirisi. `known` adların bilinen çevirisidir; bir ad bile çevrilmemişse öneri yoktur, çünkü yarısı
 * Türkçe kalan cümle eksik çeviriden kötüdür.
 */
export function suggestion(book: PhraseBook, source: string, known: (text: string) => string | undefined): string | undefined {
  if (book.texts[source]) return book.texts[source]
  const named = (text: string) => known(text) ?? known(upperFirst(text)) ?? known(lowerFirst(text)) ?? book.texts[text] ?? book.texts[upperFirst(text)]
  for (const p of book.phrases) {
    // Yan yana iki adın sınırı metinden anlaşılmaz ("Dönüş tarihi Veriliş tarihinden"): ikisi de bilinen ad olana kadar denenir.
    for (let found = p.expression(1).exec(source); found; found = p.expression(found[1]!.length + 1).exec(source)) {
      const values = p.slots.map((slot, i) => [slot, named(found![i + 1]!)] as const)
      if (values.every((v): v is readonly [string, string] => Boolean(v[1]))) return placed(p.target, new Map(values))
      if (p.slots.length === 1) break
    }
  }
  return undefined
}
