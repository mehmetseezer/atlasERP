/**
 * Alpine.data('axTranslationEditor') — modülün çevirileri (apps/server pages/builder/translations, ADR-0064). Kaynak metin
 * koddan gelir ve değişmez; yalnızca değiştirilen çeviriler gönderilir.
 */
import { __ } from '../lib/i18n.js'
import { withSaving } from './module_builder_save.js'

const fold = (text) => text.toLocaleLowerCase('tr-TR')

export const openTexts = (texts) => texts.map((t, i) => ({ key: `t${i}`, source: t.source, target: t.target, saved: t.target, suggested: t.suggested || '' }))

/** Kaynak ya da çeviride aranan metin; `missing` yalnızca çevirisi olmayanlar */
export function shownTexts(texts, find, missing) {
  const wanted = fold(find.trim())
  return texts.filter((t) => (!missing || !t.saved.trim()) && (!wanted || fold(t.source).includes(wanted) || fold(t.target).includes(wanted)))
}

export const changedTexts = (locales) =>
  Object.fromEntries(
    locales
      .map((l) => [l.code, Object.fromEntries(l.texts.filter((t) => t.target.trim() !== t.saved).map((t) => [t.source, t.target.trim()]))])
      .filter(([, entries]) => Object.keys(entries).length)
  )

export function registerTranslationEditor(Alpine) {
  Alpine.data('axTranslationEditor', () =>
    withSaving({
      kind: 'translations',
      mode: 'update',
      module: '',
      locales: [],
      active: 0,
      find: '',
      missing: false,

      init() {
        const state = JSON.parse(this.$root.dataset.state)
        this.module = state.module
        this.locales = state.locales.map((l) => ({ ...l, texts: openTexts(l.texts) }))
        this.missing = Boolean(this.language && this.left(this.language))
      },
      payload() {
        return changedTexts(this.locales)
      },
      get language() {
        return this.locales[this.active]
      },
      get shown() {
        return this.language ? shownTexts(this.language.texts, this.find, this.missing) : []
      },
      left(locale) {
        return locale.texts.filter((t) => !t.target.trim()).length
      },
      summary(locale) {
        const left = this.left(locale)
        return left ? __('{name}: {left} eksik', { name: locale.name, left }) : __('{name}: tamam', { name: locale.name })
      },
      /** Eksiklerin hepsine önerisini yazar; elle yazılana dokunmaz. */
      acceptAll() {
        for (const t of this.language.texts) if (!t.target.trim() && t.suggested) t.target = t.suggested
      },
      get suggestions() {
        return this.language ? this.language.texts.filter((t) => !t.target.trim() && t.suggested).length : 0
      },
    })
  )
}
