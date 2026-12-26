/**
 * Alpine.data('axTourEditor') — modülün tanıtım turu (apps/server pages/builder/tours, ADR-0062). Metin yazılmayan sayfa
 * dosyaya girmez; o sayfada tur ortak parçalardan oluşur.
 */
import { withSaving } from './module_builder_save.js'

/** Dosyada olup menüde olmayan sayfa (ör. kaldırılmış kayıt türü) kaybolmaz, listenin sonunda durur. */
export function editorPages(pages, tours) {
  const known = new Set(pages.map((p) => p.name))
  const extra = Object.keys(tours.pages).filter((name) => !known.has(name))
  return [...pages, ...extra.map((name) => ({ name, label: name, href: null }))].map((page) => {
    const { text = '', steps = [], auto = true } = tours.pages[page.name] ?? {}
    return { ...page, text, auto, steps: steps.map(openStep) }
  })
}

let count = 0
/** `text:` hedefi iki kutuda düzenlenir: "Yazısı şu olan" seçimi ve yazının kendisi. `mark:` elle yazılmış şablondandır. */
export function openStep({ target, title, text }) {
  const words = target.startsWith('text:')
  return { key: `s${(count += 1)}`, target: words ? 'text:' : target, words: words ? target.slice(5) : '', title, text }
}

export function writeTours(module, pages) {
  const written = pages
    .map((p) => [
      p.name,
      {
        ...(p.text.trim() ? { text: p.text.trim() } : {}),
        ...(p.steps.length ? { steps: p.steps.map((s) => ({ target: s.target === 'text:' ? `text:${s.words.trim()}` : s.target, title: s.title.trim(), text: s.text.trim() })) } : {}),
        ...(p.auto ? {} : { auto: false }),
      },
    ])
    .filter(([, page]) => Object.keys(page).length)
  return { ...(module.trim() ? { module: module.trim() } : {}), pages: Object.fromEntries(written) }
}

export function registerTourEditor(Alpine) {
  Alpine.data('axTourEditor', () =>
    withSaving({
      kind: 'tours',
      mode: 'update',
      module: '',
      intro: '',
      pages: [],
      parts: [],
      fields: {},
      maxSteps: 0,
      selected: 0,

      init() {
        const state = JSON.parse(this.$root.dataset.state)
        this.module = state.module
        this.intro = state.tours.module || ''
        this.parts = state.parts
        this.fields = state.fields
        this.maxSteps = state.maxSteps
        this.pages = editorPages(state.pages, state.tours)
      },
      payload() {
        return writeTours(this.intro, this.pages)
      },
      get page() {
        return this.pages[this.selected]
      },
      written(page) {
        return Boolean(page.text.trim() || page.steps.length)
      },
      /** Bu sayfada gösterilebilecek yerler; alanlar yalnızca oluşturucunun tanıdığı kayıtta listelenir. */
      targets(step) {
        const own = /\.(new|show)$/.test(this.page.name) ? this.fields[this.page.name.replace(/\.(new|show)$/, '')] || [] : []
        const groups = [
          { label: 'Sayfanın parçaları', options: this.parts },
          { label: 'Form alanları', options: own },
          { label: 'Diğer', options: [{ value: 'text:', label: 'Üzerinde şu yazan düğme ya da başlık' }] },
        ].filter((g) => g.options.length)
        // Listede olmayan hedef (elle yazılmış işaret ya da kaldırılmış alan) seçili kalır.
        if (step.target && !groups.some((g) => g.options.some((o) => o.value === step.target))) groups.at(-1).options.push({ value: step.target, label: step.target })
        return groups
      },
      addStep() {
        this.page.steps.push(openStep({ target: '', title: '', text: '' }))
      },
      /** Başlık boşsa hedefin adı önerilir. */
      targetChanged(step) {
        if (step.title.trim() || step.target === 'text:') return
        step.title = this.targets(step).flatMap((g) => g.options).find((o) => o.value === step.target)?.label || ''
      },
      move(index, by) {
        const { steps } = this.page
        if (!steps[index + by]) return
        steps.splice(index + by, 0, ...steps.splice(index, 1))
      },
    })
  )
}
