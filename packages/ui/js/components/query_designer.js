/**
 * Alpine.data('axQueryDesigner') — sorgu tasarımcısı (apps/server pages/builder/query, ADR-0060). Kullanıcı tabloları
 * seçer, bağlantıyı alanların hedefinden öneririz. Kaydedilen, tek birleşik kaynağı olan sıradan bir sayfadır; sonuç
 * her değişiklikte sayfa tuvalinin adresinden gerçek kayıtlarla gelir.
 */
import { __ } from '../lib/i18n.js'
import { words } from './module_builder.js'
import { withSaving } from './module_builder_save.js'
import { conditionsFor, openConditions, rowKey as key, valuesFor, VALUED, writeConditions } from './page_conditions.js'

/** Sayfadaki tek birleşik kaynağın adı */
const QUERY = 'birlesik-sorgu'
const GROUPABLE = ['enum', 'ref', 'bool', 'date']
/** Elle eşleştirilebilen alanlar (packages/cli page-joins.ts) */
const KEYS = ['text', 'ref']
/** Belgeyi doğuran kaydın kimliği (packages/cli contract-names.ts) */
const ORIGIN = 'source.id'
/** Belgeyi tanıtan numara */
const NUMBERS = ['number', 'no']
const shortName = (label) => label.slice(label.indexOf(': ') + 1).trim()

/**
 * Yeni tablonun eklenmiş tablolara bağlanabileceği yollar, en olasısı önce. Ortak kullanıcı ya da onay isteği gibi
 * sistem kayıtları iş bağı sayılmaz. `many`: bir satıra birden çok kayıt düşebilir.
 * tables: [{ as, source, label }], ilkinin `as` değeri boştur; sources: kaynak → alanlar.
 */
export function suggestLinks(tables, source, sources) {
  const fieldsOf = (id) => sources.find((s) => s.id === id)?.fields || []
  const refs = (id) => fieldsOf(id).filter((f) => f.kind === 'ref')
  const has = (id, names) => fieldsOf(id).some((f) => names.includes(f.name))
  const own = refs(source)
  const name = shortName(sources.find((s) => s.id === source)?.label || source)
  const found = { up: [], down: [], origin: [], shared: [] }
  for (const t of tables) {
    const at = (field) => (t.as ? `${t.as}.${field}` : field)
    for (const f of refs(t.source)) if (f.source === source) found.up.push({ from: at(f.name), to: 'id', many: false, label: __('{label} kaydındaki {label2} alanı', { label: t.label, label2: f.label }) })
    for (const g of own) if (g.source === t.source) found.down.push({ from: at('id'), to: g.name, many: true, label: __('{name} kaydındaki {label} alanı', { name, label: g.label }) })
    // Belgenin hangi belgeden doğduğu: faturanın kaynağı sipariş. Doğrudan bağlı kayıtlar ve belge olmayanlar için sorulmaz.
    const direct = refs(t.source).some((f) => f.source === source) || own.some((g) => g.source === t.source)
    if (!direct && has(source, NUMBERS) && has(t.source, [ORIGIN])) found.origin.push({ from: at(ORIGIN), to: 'id', many: false, label: __('{label} bu kayıttan oluşturulduysa', { label: t.label }) })
    if (!direct && has(t.source, NUMBERS) && has(source, [ORIGIN])) found.origin.push({ from: at('id'), to: ORIGIN, many: true, label: __('{name}, {label} kaydından oluşturulduysa', { name, label: t.label }) })
    for (const f of refs(t.source)) for (const g of own) if (f.source === g.source && ![source, t.source].includes(g.source) && !g.source.startsWith('base.')) found.shared.push({ from: at(f.name), to: g.name, many: true, label: __('İkisinde de aynı {label}{label2} ({label3})', { label: f.label, label2: f.label === g.label ? '' : ` / ${g.label}`, label3: t.label }) })
  }
  return [...found.up, ...found.origin, ...found.down, ...found.shared]
}

/** Kaydı tanıtan alan, bağlı olduğu kayıt, tarihi ve tutarı: listenin ilk kolonları */
export function telling(fields) {
  const name = ['number', 'no', 'name'].map((x) => fields.find((f) => f.name === x)).find(Boolean) || fields.find((f) => f.kind === 'text') || fields[0]
  const date = fields.find((f) => f.kind === 'date' && !['createdAt', 'updatedAt'].includes(f.name))
  return { name, link: fields.find((f) => f.kind === 'ref'), date, amount: amountOf(fields) }
}
/** Toplanması anlamlı ilk sayı: kur, oran ve öncelik değil */
export function amountOf(fields) {
  const numbers = fields.filter((f) => f.kind === 'number')
  const last = (f) => f.name.split('.').at(-1)
  return numbers.find((f) => /^(total|grandTotal|payable)$/.test(last(f))) || numbers.find((f) => /(amount|total|price|cost|balance|tutar|bedel|qty)/i.test(last(f))) || numbers.find((f) => !/(rate|percent|priority|year|month|level)$/i.test(last(f)))
}

/** Anahtar sırası ve boş ayarlar karşılaştırmayı bozmaz. */
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]))
      : value

export function registerQueryDesigner(Alpine) {
  Alpine.data('axQueryDesigner', () =>
    withSaving({
      kind: 'page',
      mode: 'create',
      module: '',
      sources: [],
      looks: {},
      head: { id: '', title: '', icon: '' },
      autoId: true,
      /** İlki ana tablodur: { key, as, source, label, from, to, custom, required } */
      tables: [],
      view: 'list',
      columns: [],
      sort: '',
      descending: false,
      limit: 50,
      groups: [],
      period: '',
      values: [],
      ranked: false,
      chart: { look: '', group: '', split: '', measure: '', calc: '' },
      where: [],
      /** Sayfayı açanın değiştirebildiği süzgeçler */
      asks: [],
      /** Sayfa tasarımında değiştirilmiş: burada kaydedilirse o değişiklikler silinirdi */
      foreign: false,
      timer: undefined,

      init() {
        const s = JSON.parse(this.$root.dataset.state || '{}')
        this.mode = s.mode || 'create'
        this.module = s.module || ''
        this.sources = s.sources || []
        this.looks = s.looks || {}
        if (s.page) {
          this.autoId = false
          this.read(s.page)
          this.foreign = JSON.stringify(canonical(this.payload())) !== JSON.stringify(canonical(s.page))
        }
        if (!this.$refs.result) return
        this.$root.addEventListener('turbo:before-fetch-response', (event) => this.received(event))
        this.$watch('drawing', () => {
          clearTimeout(this.timer)
          this.timer = setTimeout(() => this.draw(), 250)
        })
        this.draw()
      },
      destroy() {
        clearTimeout(this.timer)
      },

      // --- Tablolar ---
      get main() {
        return this.tables[0]
      },
      sourceLabel(id) {
        return this.sources.find((s) => s.id === id)?.label || id
      },
      own(id) {
        return this.sources.find((s) => s.id === id)?.fields || []
      },
      start(source) {
        this.tables = source ? [{ key: key(), as: '', source, label: shortName(this.sourceLabel(source)), from: '', to: '', custom: false, required: false }] : []
        const { name, link, date, amount } = telling(this.own(source))
        this.columns = [...new Set([name, link, date, amount].flatMap((f) => (f ? [f.name] : [])))]
        this.sort = ''
        this.where = []
        this.asks = []
        this.fresh()
      },
      /** Özet ve grafiğin ilk seçimleri */
      fresh() {
        const group = this.fields.find((f) => GROUPABLE.includes(f.kind)) || this.fields[0]
        // Farklı para birimleri toplanmasın diye varsa yerel para tutarı seçilir.
        const number = this.fields.find((f) => /(total|amount)Local$/.test(f.name)) || amountOf(this.fields)
        this.groups = group ? [group.name] : []
        this.values = [{ key: key(), field: '', calc: '' }, ...(number ? [{ key: key(), field: number.name, calc: '' }] : [])]
        this.chart = { look: '', group: group?.name || '', split: '', measure: number?.name || '', calc: '' }
      },
      suggestions(source, before = this.tables) {
        return suggestLinks(before, source, this.sources)
      },
      /** Bağlanabilen tablolar önce */
      choices(suggested) {
        return this.sources.filter((s) => (this.suggestions(s.id).length > 0) === suggested)
      },
      add(source) {
        if (!source) return
        const link = this.suggestions(source)[0]
        const label = shortName(this.sourceLabel(source))
        const same = this.tables.filter((t) => t.source === source).length
        const stem = source.split('.').at(-1)
        // Satırdaki ad ana kaydın alanıyla ve öbür tablolarla karışmamalı.
        const taken = new Set([...this.own(this.main.source).map((f) => f.name.split('.')[0]), ...this.tables.map((t) => t.as)])
        let [as, n] = [stem, 2]
        while (taken.has(as) || as === 'id') as = `${stem}-${n++}`
        this.tables.push({ key: key(), as, source, label: same ? `${label} ${same + 1}` : label, from: link?.from || '', to: link?.to || '', custom: !link, required: false })
        const { name, amount } = telling(this.own(source))
        for (const f of new Set([name, amount])) if (f) this.columns.push(`${as}.${f.name}`)
      },
      /** Tabloyu ve ona bağlı olanları çıkarır; seçilmiş alanları da gider. */
      remove(i) {
        const gone = new Set([this.tables[i].as])
        for (const t of this.tables.slice(i + 1)) if (gone.has(t.from.split('.')[0]) && t.from.includes('.')) gone.add(t.as)
        this.tables = this.tables.filter((t) => !gone.has(t.as))
        const kept = new Set(this.fields.map((f) => f.name))
        this.columns = this.columns.filter((x) => kept.has(x))
        this.groups = this.groups.filter((x) => kept.has(x))
        this.asks = this.asks.filter((x) => kept.has(x))
        this.where = this.where.filter((c) => kept.has(c.field))
        this.values = this.values.filter((v) => !v.field || kept.has(v.field))
        if (!kept.has(this.sort)) this.sort = ''
        const fallback = { ...this.chart }
        for (const name of ['group', 'split', 'measure']) if (!kept.has(fallback[name])) fallback[name] = ''
        this.chart = fallback
        if (!this.groups.length || !this.values.length || !this.chart.group) this.fresh()
      },
      linkOf: (t) => (t.custom ? 'custom' : `${t.from}|${t.to}`),
      pickLink(t, value) {
        t.custom = value === 'custom'
        if (!t.custom) [t.from, t.to] = value.split('|')
      },
      suggestionsAt(i) {
        return this.suggestions(this.tables[i].source, this.tables.slice(0, i))
      },
      /** Elle eşleştirmede önceki tabloların alanları */
      keysBefore(i) {
        return this.tables.slice(0, i).flatMap((t) => this.keysOf(t.source).map((f) => ({ name: t.as ? `${t.as}.${f.name}` : f.name, label: `${t.label}: ${f.label}` })))
      },
      keysOf(source) {
        return [{ name: 'id', label: __('Kaydın kendisi') }, ...this.own(source).filter((f) => KEYS.includes(f.kind))]
      },
      /** Bir satıra birden çok kayıt düşebilen bağlantı */
      multiplies: (t) => Boolean(t.to) && t.to !== 'id',

      // --- Alanlar ---
      get fields() {
        return this.tables.flatMap((t) => this.own(t.source).map((f) => (t.as ? { ...f, name: `${t.as}.${f.name}`, label: `${t.label}: ${f.label}` } : f)))
      },
      fieldOf(name) {
        return this.fields.find((f) => f.name === name)
      },
      fieldsOf(kinds) {
        return kinds ? this.fields.filter((f) => kinds.includes(f.kind)) : this.fields
      },
      ownFields(t) {
        return this.own(t.source).map((f) => ({ name: t.as ? `${t.as}.${f.name}` : f.name, label: f.label }))
      },
      toggle(list, name, on) {
        this[list] = on ? [...this[list], name] : this[list].filter((x) => x !== name)
      },
      shift(i, step) {
        const next = [...this.columns]
        ;[next[i], next[i + step]] = [next[i + step], next[i]]
        this.columns = next
      },

      // --- Koşullar ---
      addCondition() {
        const f = this.fields.find((x) => x.kind === 'enum') || this.fields[0]
        if (f) this.where.push({ key: key(), field: f.name, is: conditionsFor(f.kind)[0].value, values: [] })
      },
      conditionsOf(name) {
        return conditionsFor(this.fieldOf(name)?.kind)
      },
      needsValue: (is) => VALUED.includes(is),
      conditionChanged(c) {
        c.values = []
        if (!this.conditionsOf(c.field).some((x) => x.value === c.is)) c.is = this.conditionsOf(c.field)[0].value
      },
      valuesOf(name) {
        return valuesFor(this.fieldOf(name))
      },

      // --- Grafik ---
      needs(what) {
        return Boolean(this.looks[this.chart.look]?.needs?.includes(what))
      },
      /** Burada ayarı olmayan türler (hedef, ikinci eksen) sayfa tasarımında kurulur. */
      get chartLooks() {
        return Object.entries(this.looks)
          .filter(([, x]) => !x.needs?.some((n) => ['against', 'target'].includes(n)))
          .map(([value, x]) => ({ value, label: x.label }))
      },
      lookChanged() {
        const c = this.chart
        if (this.needs('date') && this.fieldOf(c.group)?.kind !== 'date') c.group = this.fieldsOf(['date'])[0]?.name || ''
        if (this.needs('single') || c.split === c.group) c.split = ''
        if (this.needs('split') && !c.split) c.split = this.fields.find((f) => GROUPABLE.includes(f.kind) && f.name !== c.group)?.name || ''
        if (this.needs('measure') && !c.measure) c.measure = this.fieldsOf(['number'])[0]?.name || ''
      },

      // --- Tanım ---
      titleChanged() {
        if (this.autoId) this.head.id = words(this.head.title).join('-')
      },
      get suggestedTitle() {
        const names = this.tables.map((t) => t.label)
        return names.length > 1 ? `${names.slice(0, -1).join(', ')} ve ${names.at(-1)}` : names.join('')
      },
      block() {
        const where = writeConditions(this.where)
        const more = where.length ? { where } : {}
        const base = { source: QUERY, ...more }
        const limit = Number(this.limit) > 0 ? { limit: Number(this.limit) } : {}
        if (this.view === 'report')
          return {
            type: 'summary',
            ...base,
            groups: [...this.groups],
            ...(this.period && this.groups.some((g) => this.fieldOf(g)?.kind === 'date') ? { period: this.period } : {}),
            values: this.values.map((v) => ({ ...(v.field ? { field: v.field } : {}), ...(v.field && v.calc ? { calc: v.calc } : {}) })),
            ...(this.ranked ? { ranked: true } : {}),
            ...limit,
          }
        if (this.view === 'chart') {
          const { look, group, split, measure, calc } = this.chart
          return {
            type: 'chart',
            ...base,
            group,
            ...(look ? { look } : {}),
            ...(this.period && this.fieldOf(group)?.kind === 'date' ? { period: this.period } : {}),
            ...(split ? { split } : {}),
            ...(measure ? { measure, ...(calc ? { calc } : {}) } : {}),
            ...limit,
          }
        }
        return { type: 'data-table', ...base, columns: [...this.columns], ...(this.sort ? { sort: `${this.descending ? '-' : ''}${this.sort}` } : {}), ...limit }
      },
      payload() {
        const title = this.head.title.trim()
        return {
          version: 1,
          id: this.head.id.trim(),
          title,
          ...(this.head.icon.trim() ? { icon: this.head.icon.trim() } : {}),
          joins: [
            {
              id: QUERY,
              label: title,
              from: this.main?.source || '',
              links: this.tables.slice(1).map((t) => ({ as: t.as, source: t.source, from: t.from, to: t.to, label: t.label, ...(t.required ? { required: true } : {}) })),
            },
          ],
          blocks: [
            ...(this.asks.length ? [{ type: 'section', columns: 4, blocks: this.asks.map((field) => ({ type: 'form-field', source: QUERY, field })) }] : []),
            this.block(),
          ],
        }
      },
      /** Kayıtlı sayfayı açar; tanımadığı parça kalırsa `foreign` işaretlenir. */
      read(page) {
        this.head = { id: page.id, title: page.title, icon: page.icon || '' }
        const join = page.joins?.[0]
        if (!join) return
        const table = (as, source, label) => ({ key: key(), as, source, label, from: '', to: '', custom: false, required: false })
        this.start(join.from)
        for (const l of join.links) {
          const before = [...this.tables]
          const known = this.suggestions(l.source, before).some((x) => x.from === l.from && x.to === l.to)
          this.tables.push({ ...table(l.as, l.source, l.label || shortName(this.sourceLabel(l.source))), from: l.from, to: l.to, custom: !known, required: Boolean(l.required) })
        }
        this.fresh()
        const b = page.blocks.at(-1)
        this.asks = page.blocks.length > 1 ? (page.blocks[0].blocks || []).flatMap((x) => (x.type === 'form-field' ? [x.field] : [])) : []
        if (!b) return
        this.where = openConditions(b.where)
        this.limit = b.limit || ''
        this.period = b.period || ''
        if (b.type === 'data-table') Object.assign(this, { view: 'list', columns: [...b.columns], sort: (b.sort || '').replace(/^-/, ''), descending: Boolean(b.sort?.startsWith('-')) })
        if (b.type === 'summary') Object.assign(this, { view: 'report', groups: [...b.groups], values: b.values.map((v) => ({ key: key(), field: v.field || '', calc: v.calc || '' })), ranked: Boolean(b.ranked) })
        if (b.type === 'chart') Object.assign(this, { view: 'chart', chart: { look: b.look || '', group: b.group, split: b.split || '', measure: b.measure || '', calc: b.calc || '' } })
      },
      review() {
        if (this.head.title.trim()) return this.preview()
        this.error = __('Kaydetmeden önce sorguya bir ad verin.')
        this.$refs.name?.focus()
      },

      // --- Sonuç ---
      /** Yarım kalan seçimde boş metin: son sonuç ekranda kalır, eksik olan `missing` ile söylenir. */
      get drawing() {
        if (!this.main || this.missing) return ''
        const page = this.payload()
        const title = page.title || this.suggestedTitle
        return JSON.stringify({ ...page, id: 'tuval', title, joins: [{ ...page.joins[0], label: title }] })
      },
      get missing() {
        if (!this.main) return ''
        const open = this.tables.slice(1).find((t) => !t.from || !t.to)
        if (open) return __('{label} tablosunun hangi alanla bağlanacağını seçin.', { label: open.label })
        if (this.view === 'list' && !this.columns.length) return __('Listede görünecek en az bir alan seçin.')
        if (this.view === 'report' && !this.groups.length) return __('Rapor için en az bir grup alanı seçin.')
        if (this.view === 'chart' && !this.chart.group) return __('Grafiğin neye göre gruplanacağını seçin.')
        return ''
      },
      draw() {
        const text = this.drawing
        if (!text) return
        const form = this.$refs.drawing
        form.elements.payload.value = text
        form.requestSubmit()
      },
      received(event) {
        const { fetchResponse } = event.detail
        if (fetchResponse.succeeded) {
          this.error = ''
          return
        }
        event.preventDefault()
        fetchResponse.responseText.then((text) => (this.error = text.slice(0, 300) || __('Sonuç alınamadı.')))
      },
    })
  )
}
