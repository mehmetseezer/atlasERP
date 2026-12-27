/**
 * Modülün çevirileri (ADR-0064): `i18n/<dil>.json`. Kaynak metinler koddan gelir; burada yalnızca karşılıkları yazılır.
 * Boş bırakılan çeviri ve çevirisi değişen addan türeyen cümleler Plan.preview içinde önerilerle dolar.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalogText, moduleTranslations, placeholderError, platformLocales } from '../i18n/module_catalog.ts'
import { Plan, PlanError } from '../plan.ts'

export const TRANSLATIONS_FILE = /(^|\/)i18n\/[a-z]{2}\.json$/

export function makeTranslationsFrom(o: { readonly root: string; readonly addons: string; readonly module: string; readonly translations: Readonly<Record<string, unknown>> }): Plan {
  const dir = join(o.root, o.addons, o.module)
  const plan = new Plan(o.root)
  for (const [locale, given] of Object.entries(o.translations)) {
    if (!platformLocales().includes(locale)) throw new PlanError(`"${locale}" dili tanımlı değil (kullanılabilen: ${platformLocales().join(', ')})`)
    if (!given || typeof given !== 'object' || Array.isArray(given)) throw new PlanError(`"${locale}": kaynak metin ve çevirisi bekleniyor`)
    const entries = Object.fromEntries(moduleTranslations(dir, locale).map((t) => [t.source, t.target]))
    for (const [source, target] of Object.entries(given)) {
      if (!Object.hasOwn(entries, source)) throw new PlanError(`"${source}" bu modülün metni değil; sayfayı yenileyin`)
      if (typeof target !== 'string') throw new PlanError(`"${source}": çeviri metin olmalı`)
      const problem = target.trim() ? placeholderError(source, target) : undefined
      if (problem) throw new PlanError(`"${source}": ${problem}`)
      entries[source] = target.trim()
    }
    const path = join(dir, 'i18n', `${locale}.json`)
    const content = catalogText(entries)
    if (!existsSync(path)) plan.create(path, content)
    else if (readFileSync(path, 'utf8') !== content) plan.edit(path, () => content)
  }
  return plan
}
