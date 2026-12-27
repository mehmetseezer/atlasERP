/**
 * Module builder · kayıt tasarımı: alanın açıklaması ve form bölümü, başlık alanı, liste sütunları ve sırası, birlikte
 * benzersiz alanlar, kopyalama; ayrıca toplu alan ekleme, sürükleyerek sıralama ve canlı önizleme.
 * Alanlara anahtarla bağlanır: ad değişince bağ kopmaz, silinen alan tanıma yazılmaz.
 */
import { __ } from '../lib/i18n.js'
import { dateText, numberLocale } from '../lib/format.js'
let counter = 0
const key = () => `d${++counter}`
const NOTES = __('Notlar')
const LIST_SIZE = 6
const NUMERIC = ['int', 'decimal', 'money']
const SYSTEM_SORT = [
  { value: 'createdAt', label: __('Açılış zamanı') },
  { value: 'updatedAt', label: __('Son değişiklik') },
]

export const designField = (input = {}) => ({
  help: input.help || '',
  section: input.section || '',
  /** Metin alanının biçimi; gizli alanınki `format` içindedir */
  textFormat: input.type === 'text' ? input.format || '' : '',
})

export const designState = () => ({
  view: 'design',
  previewTab: 'form',
  titleField: '',
  copy: false,
  list: { custom: false, columns: [], sort: '', desc: false },
  uniques: [],
  bulkOpen: false,
  bulkText: '',
  drag: { list: null, index: -1 },
})

const fold = (text) => text.toLocaleLowerCase('tr-TR')
/** Etiketten tür tahmini; ilk uyan kural geçerlidir. */
const GUESSES = [
  [/e-?posta|e-?mail/, { type: 'text', format: 'email' }],
  [/telefon|gsm|faks|cep no/, { type: 'text', format: 'phone' }],
  [/web|url|internet adresi|bağlantı adresi/, { type: 'text', format: 'url' }],
  [/saati?$/, { type: 'text', format: 'time' }],
  [/tarih|vade$|günü$/, { type: 'date' }],
  [/tutar|fiyat|ücret|bedel|bütçe|maliyet|bakiye|limit/, { type: 'money' }],
  [/miktar|oran|yüzde|ağırlık|kapasite/, { type: 'decimal' }],
  [/adet|sayısı$|sıra|yıl$|gün$|puan/, { type: 'int' }],
  [/açıklama|not$|notlar|notu$|adres|detay/, { type: 'textarea' }],
  [/ mi$| mı$| mu$| mü$|^aktif|^etkin|var mı/, { type: 'bool' }],
]
const TYPE_WORDS = { 'metin': 'text', 'uzun metin': 'textarea', 'tam sayı': 'int', 'sayı': 'decimal', 'ondalık': 'decimal', 'tutar': 'money', 'para': 'money', 'tarih': 'date', 'evet/hayır': 'bool' }

/**
 * Yapıştırılan metinden alanlar: her satır bir alan, ya da Excel başlık satırı (sekmeyle ayrılmış).
 * "Durum: Açık, Kapalı" seçim listesi olur; "Kapora: tutar" türü söyler; sondaki * zorunlu demektir.
 * `links` verilirse başka bir kaydın adını taşıyan satır o kayda bağlanır: "Müşteri", "Alıcı: Müşteri", "Sorumlu: kullanıcı".
 */
export function parseFieldLines(text, links = []) {
  const target = (name) => links.find((l) => l.names.some((n) => n && fold(n) === fold(name)))?.target
  return String(text)
    .split(/[\n\t]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [, head, tail = ''] = /^([^:]+)(?::(.*))?$/.exec(line) || [undefined, line.replaceAll(':', ' ')]
      const required = /\*\s*$/.test(head) || /\*\s*$/.test(tail)
      const label = head.replace(/\*\s*$/, '').trim()
      const rest = tail.replace(/\*\s*$/, '').trim()
      const options = rest.split(',').map((o) => o.trim()).filter(Boolean)
      if (options.length > 1) return { label, required, type: 'select', options }
      const linked = target(rest || label)
      if (linked) return { label, required, type: 'relation', target: linked }
      const named = TYPE_WORDS[fold(rest)]
      const guess = named ? { type: named } : GUESSES.find(([re]) => re.test(fold(label)))?.[1] || { type: 'text' }
      return { label, required: required && guess.type !== 'bool', ...guess }
    })
    .filter((f) => f.label)
}

export const designMethods = {
  loadDesign(d) {
    this.titleField = d.title ? this.fieldKey(d.title) : ''
    this.copy = Boolean(d.copy)
    const { columns, sort } = d.list || {}
    this.list = {
      custom: Boolean(columns?.length),
      columns: (columns || []).map((n) => this.fieldKey(n)).filter(Boolean),
      sort: sort ? (SYSTEM_SORT.some((s) => s.value === sort.field) ? sort.field : this.fieldKey(sort.field)) : '',
      desc: Boolean(sort?.desc),
    }
    this.uniques = (d.unique || []).map((u) => ({ key: key(), fields: u.fields.map((n) => this.fieldKey(n)).filter(Boolean) }))
  },
  named(f) {
    return Boolean(f.name.trim())
  },

  // --- Başlık ---
  titleChoices() {
    return this.fields.filter((f) => this.named(f) && ['text', 'code', 'number'].includes(f.type) && this.isOpen(f) && !f.show.on)
  },
  /** Seçilmemişse üreticinin bulacağı alan (packages/cli/src/fields.ts titleField) */
  titleKey() {
    const all = this.titleChoices()
    if (all.some((f) => f.key === this.titleField)) return this.titleField
    const record = all.find((f) => f.type === 'number') || all.find((f) => f.type === 'code') || all.find((f) => f.type === 'text')
    const found = all.find((f) => f.type === 'text' && f.name === 'name') || all.find((f) => f.type === 'text' && f !== record) || record
    return found?.key || ''
  },

  // --- Liste ---
  listable() {
    return this.fields.filter((f) => this.named(f) && f.type !== 'textarea')
  },
  listed() {
    const all = this.listable()
    return this.list.custom ? this.list.columns.map((k) => all.find((f) => f.key === k)).filter(Boolean) : all.slice(0, LIST_SIZE)
  },
  listToggled() {
    if (this.list.custom && !this.list.columns.length) this.list.columns = this.listable().slice(0, LIST_SIZE).map((f) => f.key)
  },
  addColumn(k) {
    if (k && !this.list.columns.includes(k)) this.list.columns.push(k)
  },
  moveColumn(k, step) {
    // Silinmiş alanın anahtarı listede kalmış olabilir; sıra görünen sütunlara göredir.
    this.list.columns = this.listed().map((f) => f.key)
    this.move(this.list.columns, this.list.columns.indexOf(k), step)
  },
  removeColumn(k) {
    this.list.columns = this.list.columns.filter((x) => x !== k)
  },
  sortChoices() {
    const own = this.fields.filter((f) => this.named(f) && ['text', 'code', 'number', 'int', 'date', 'bool'].includes(f.type) && this.isOpen(f))
    return [...own.map((f) => ({ value: f.key, label: f.label || f.name })), ...SYSTEM_SORT]
  },

  // --- Birlikte benzersiz ---
  uniqueChoices() {
    const asked = new Set(this.hasMachine ? this.transitions.flatMap((t) => t.asks.map((a) => a.field)) : [])
    return this.fields.filter((f) => this.named(f) && ['text', 'int', 'date', 'select', 'relation'].includes(f.type) && this.isOpen(f) && !f.readOnly && !asked.has(f.key))
  },
  addUnique() {
    this.uniques.push({ key: key(), fields: [] })
  },

  // --- Tanım ---
  designPayload() {
    const names = (keys, allowed) => allowed.filter((f) => keys.includes(f.key)).map((f) => f.name.trim())
    const title = this.titleChoices().find((f) => f.key === this.titleField)
    const columns = this.list.custom ? this.listed().map((f) => f.name.trim()) : []
    const by = this.sortChoices().find((s) => s.value === this.list.sort)
    const sort = by ? { field: this.fieldName(by.value) || by.value, ...(this.list.desc ? { desc: true } : {}) } : undefined
    const unique = this.uniques.map((u) => ({ fields: names(u.fields, this.uniqueChoices()) })).filter((u) => u.fields.length)
    return {
      ...(title ? { title: title.name.trim() } : {}),
      ...(unique.length ? { unique } : {}),
      ...(columns.length || sort ? { list: { ...(columns.length ? { columns } : {}), ...(sort ? { sort } : {}) } } : {}),
      ...(this.copy ? { copy: true } : {}),
    }
  },
  designFieldPayload(f) {
    const header = this.fields.includes(f)
    return { ...(f.type === 'text' ? { format: f.textFormat } : {}), help: header ? f.help.trim() : '', section: header ? f.section.trim() : '' }
  },

  // --- Alan ekleme ve sıralama ---
  bulkFields() {
    // Başka modülün kaydı "Cariler: Cari" diye görünür; satırda yalnızca kayıt adı yazılır.
    return parseFieldLines(this.bulkText, this.relations.filter((r) => !r.blocked).map((r) => ({ names: [r.label?.split(': ').at(-1)], target: r.target })))
  },
  typeLabel(type) {
    return this.types.find((t) => t.value === type)?.label || type
  },
  addBulk() {
    const taken = new Set(this.fields.map((f) => f.name))
    for (const found of this.bulkFields()) {
      const base = this.nameFrom(found.label) + (found.type === 'relation' ? __('Id') : '')
      let name = base
      for (let n = 2; name && taken.has(name); n++) name = `${base}${n}`
      taken.add(name)
      const f = this.newField({ ...found, name, options: (found.options || []).map((label) => ({ value: this.optionValue(label), label })) })
      f.auto = name === base
      this.fields.push(f)
    }
    this.bulkText = ''
    this.bulkOpen = false
  },
  dragStart(list, index, event) {
    this.drag = { list, index }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', '')
  },
  dragOver(list, index, event) {
    if (this.drag.list !== list) return
    event.preventDefault()
    if (this.drag.index === index) return
    list.splice(index, 0, list.splice(this.drag.index, 1)[0])
    this.drag.index = index
  },
  dragEnd() {
    this.drag = { list: null, index: -1 }
  },

  // --- Bölümler ve önizleme ---
  sectionNames() {
    return [...new Set(this.fields.map((f) => f.section.trim()).filter(Boolean))]
  },
  /** Formun bölümleri; aynı sıra packages/cli/templates/entity `formSections` içindedir. */
  sections() {
    const own = this.head.label.trim() || (this.kind === 'settings' ? __('Ayarlar') : __('Kayıt'))
    const notes = this.kind === 'settings' ? own : NOTES
    const groups = new Map()
    for (const f of this.fields.filter((x) => this.named(x))) {
      const name = f.section.trim() || (f.type === 'textarea' ? notes : own)
      groups.set(name, [...(groups.get(name) || []), f])
    }
    const middle = [...groups.keys()].filter((n) => n !== own && n !== notes)
    return [...new Set([own, ...middle, notes])].filter((n) => groups.has(n)).map((name) => ({ name, fields: groups.get(name) }))
  },
  /** Koşullu alan önizlemede, koşulu ilk değerle sağlanıyorsa görünür. */
  hintOf(f) {
    const limits = NUMERIC.includes(f.type) ? [f.min ? __('En az {min}', { min: f.min }) : '', f.max ? __('En çok {max}', { max: f.max }) : ''].filter(Boolean).join(', ') : ''
    const by = f.show.on && this.fields.find((x) => x.key === f.show.by)
    const values = by ? this.conditionValues(f).filter((v) => f.show.values.includes(v.value)).map((v) => v.label).join(', ') : ''
    return [f.help, limits, by ? __('Yalnızca {name}: {values} iken görünür', { name: by.label || by.name, values: values || '…' }) : '', f.guard.on ? __('İzne bağlı') : ''].filter(Boolean).join('. ')
  },
  /** Önizlemedeki örnek değer; n satır sırasıdır. */
  sampleOf(f, n = 0) {
    const day = new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const text = { email: 'ad@ornek.com', phone: '+90 212 555 00 00', url: 'https://ornek.com', time: `0${8 + (n % 2)}:30` }
    const samples = {
      text: text[f.textFormat] || `${f.label || f.name} ${n + 1}`,
      code: `${(f.label || 'K').slice(0, 1).toLocaleUpperCase('en-US')}-00${n + 1}`,
      textarea: __('Uzun metin'),
      int: String((n + 1) * 5),
      decimal: ((n + 1) * 12.5).toLocaleString(numberLocale()),
      money: ((n + 1) * 1250).toLocaleString(numberLocale(), { minimumFractionDigits: 2 }),
      date: dateText(day),
      bool: n % 2 ? __('Hayır') : __('Evet'),
      select: f.options.filter((o) => o.label)[n % Math.max(1, f.options.filter((o) => o.label).length)]?.label || __('Seçenek'),
      relation: __('Bağlı kayıt {value}', { value: n + 1 }),
      number: this.sample(f.pattern || '').replace(/1$/, String(n + 1)),
      secret: '*******42',
    }
    return samples[f.type] || ''
  },
  isNumber: (f) => NUMERIC.includes(f.type),
  previewTotals() {
    return this.hasLines ? this.totalChoices.filter((c) => this.totals[c.key]).map((c) => this.totals[c.key].label || c.suggested) : []
  },
  goTo(id) {
    this.view = 'design'
    this.$nextTick(() => {
      const anchor = document.getElementById(id)
      // Kapalı bölüme gidilince açılır.
      anchor?.nextElementSibling?.querySelector('.ax-section__head[aria-expanded="false"]')?.click()
      anchor?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  },

  /** Kopyadan başlanan yeni tasarımda hiçbir parça henüz kayıtlı değildir. */
  detach() {
    const own = this.head.name
    this.markNew()
    // Olay adı modülde tektir; kopya aynı olayı yayımlayamaz.
    this.publishes = []
    for (const f of this.fields) if (f.type === 'relation' && f.target === own) f.target = ''
    Object.assign(this.head, { name: '', plural: '', label: this.head.label ? __('{label} kopyası', { label: this.head.label }) : '', pluralLabel: '' })
    this.autoName = this.autoPlural = true
    this.headLabelChanged()
  },
  markNew() {
    const visit = (node) => {
      if (!node || typeof node !== 'object') return
      if ('existing' in node) node.existing = false
      if ('stored' in node) node.stored = ''
      for (const child of Object.values(node)) visit(child)
    }
    for (const part of [this.fields, this.lineFields, this.amount, this.totals, this.states, this.transitions, this.reports, this.ownership, this.team, this.messages, this.panels, this.listens]) visit(part)
    this.linesExisting = this.machineExisting = this.exportExisting = this.reportsExisting = this.customFieldsExisting = this.panelSlotExisting = false
  },
}
