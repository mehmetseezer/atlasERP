/**
 * Alpine.data('axProgramBuilder') — hazır ya da boş programdan modül kurma (apps/server pages/builder/program).
 * Kullanıcı tabloyu düz metinle anlatır; burada builder'ın kayıt türü tanımına çevrilir. Denetim sunucudadır.
 */
import { __ } from '../lib/i18n.js'
import { camelName, words } from './module_builder.js'
import { parseFieldLines } from './module_builder_design.js'
import { withSaving } from './module_builder_save.js'

let counter = 0
const key = () => `p${++counter}`
const slug = (label) => words(label).join('-')
const USER = { names: [__('kullanıcı'), 'personel', __('sorumlu kişi')], target: 'base.user' }

/** "Müşteri" → "Müşteriler", "Kart" → "Kartlar"; son ünlünün kalınlığına bakar. */
export function pluralOf(label) {
  const text = String(label || '').trim()
  const vowel = text.toLocaleLowerCase('tr-TR').match(/[aıoueiöü]/g)?.at(-1)
  return text && text + (vowel && __('aıou').includes(vowel) ? 'lar' : 'ler')
}

/** "Açık > Yapılıyor > Bitti | İptal": sıradaki her duruma bir düğme, | sonrası her adımdan geçilen yan durum. */
export function parseFlow(text) {
  const [main = '', side = ''] = String(text || '').split('|')
  const list = (part, by) => part.split(by).map((x) => x.trim()).filter(Boolean)
  const steps = list(main, /[>→]/)
  if (steps.length < 2) return undefined
  const id = (label) => words(label).join('_')
  const asides = list(side, ',')
  const button = (label, from) => ({ id: `${slug(label)}-yap`, label, from: from.map(id), to: id(label) })
  return {
    states: [
      ...steps.map((label, i) => ({ id: id(label), label, ...(i ? { tone: i === steps.length - 1 ? 'success' : 'info' } : {}) })),
      ...asides.map((label) => ({ id: id(label), label, tone: 'danger', aside: true })),
    ],
    transitions: [...steps.slice(1).map((label, i) => button(label, [steps[i]])), ...asides.map((label) => button(label, steps.slice(0, -1)))],
  }
}

/** Anlatılan tablonun tanımı; başka tablonun adını taşıyan alan ona bağlanır ve o kaydın ekranında listelenir. */
export function tableDefinition(table, { module, tables }) {
  const links = [...tables.map((t) => ({ names: [t.label], target: slug(t.label) })), USER]
  const taken = new Set()
  const fields = fieldInputs(table.fields, links, taken)
  if (!fields.length) fields.push({ name: 'ad', type: 'text', label: __('Ad'), required: true })
  const flow = parseFlow(table.flow)
  const date = fields.find((f) => f.type === 'date')
  const panels = panelsOf(fields, module)
  return {
    version: 1,
    name: slug(table.label),
    plural: slug(table.plural),
    label: table.label.trim(),
    pluralLabel: table.plural.trim(),
    ...(table.icon ? { icon: table.icon } : {}),
    menu: flow ? __('İşlemler') : __('Tanımlar'),
    fields,
    ...(flow || {}),
    ...(flow ? { board: { by: 'status' }, timeline: true } : {}),
    ...(date ? { calendar: { date: date.name } } : {}),
    ...(panels.length ? { panels } : {}),
    export: true,
  }
}

function fieldInputs(text, links, taken) {
  return parseFieldLines(text, links).map(({ label, required, type, options, format, target }) => {
    const base = camelName(label) + (target ? __('Id') : '')
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`
    taken.add(name)
    return {
      name,
      type,
      label,
      ...(required ? { required: true } : {}),
      ...(format ? { format } : {}),
      ...(target ? { target } : {}),
      ...(options ? { options: options.map((o) => ({ value: slug(o), label: o })) } : {}),
    }
  })
}
/** Aynı kayda iki bağlantı varsa ilki listelenir: panelin kaydı tek alandan süzülür. */
const panelsOf = (fields, module) => {
  const parents = new Map()
  for (const f of fields) if (f.type === 'relation' && !f.target.includes('.') && !parents.has(f.target)) parents.set(f.target, f.name)
  return [...parents].map(([parent, field]) => ({ slot: `${module}.${parent}-panel`, input: `${camelName(parent)}Id`, field }))
}

const linksOf = (d) => [...d.fields, ...(d.lines?.fields || [])].filter((f) => f.type === 'relation' && f.target !== d.name).map((f) => f.target)

/** Seçilen hazır tablolar, eklenen alanlar ve anlatılan tablolardan programın bütün tanımları */
export function programEntities({ module, from, ready, tables }) {
  const chosen = ready.filter((r) => r.on)
  const names = [...chosen.map((r) => ({ label: r.definition.label })), ...tables]
  const links = [...names.map((t) => ({ names: [t.label], target: slug(t.label) })), USER]
  const out = [
    ...chosen.map(({ definition, extra }) => {
      // Alpine nesneleri Proxy ile sarar, structuredClone onları kopyalayamaz; tanım zaten JSON'dur.
      const d = JSON.parse(JSON.stringify(definition))
      // Hazır tanımdaki panel yuvaları programın özgün koduyla yazılıdır.
      if (d.panels) d.panels = d.panels.map((p) => ({ ...p, slot: p.slot.replace(new RegExp(`^${from}\\.`), `${module}.`) }))
      if (extra.trim()) {
        const added = fieldInputs(extra, links, new Set(d.fields.map((f) => f.name)))
        const known = new Set((d.panels || []).map((p) => p.slot))
        const panels = panelsOf(added, module).filter((p) => !known.has(p.slot))
        d.fields = [...d.fields, ...added]
        if (panels.length) d.panels = [...(d.panels || []), ...panels]
      }
      return d
    }),
    ...tables.map((t) => tableDefinition(t, { module, tables: names })),
  ]
  const parents = new Set(out.flatMap((d) => (d.panels || []).map((p) => p.slot)))
  return out.map((d) => (parents.has(`${module}.${d.name}-panel`) ? { ...d, panelSlot: true } : d))
}

const emptyTable = (given = {}) => ({ key: key(), label: '', plural: '', autoPlural: true, icon: '', fields: '', flow: '', ...given })

export function registerProgramBuilder(Alpine) {
  Alpine.data('axProgramBuilder', () =>
    withSaving({
      kind: 'program',
      module: '',
      mode: 'create',
      from: '',
      head: { id: '', label: '', description: '', iconShape: '', iconColor: '' },
      autoId: true,
      ready: [],
      tables: [],
      overview: true,

      init() {
        const s = JSON.parse(this.$root.dataset.state || '{}')
        const t = s.template
        if (!t) {
          Object.assign(this.head, { iconShape: s.iconShape, iconColor: s.iconColor })
          this.tables = [emptyTable()]
          return
        }
        this.from = t.from
        Object.assign(this.head, { id: t.id, label: t.name, description: t.description, iconShape: t.iconShape, iconColor: t.iconColor })
        this.ready = t.entities.map((definition) => ({ key: key(), on: true, open: false, extra: '', definition }))
      },
      nameChanged() {
        if (this.autoId) this.head.id = words(this.head.label).join('').slice(0, 30)
      },
      tableNamed(t) {
        if (t.autoPlural) t.plural = pluralOf(t.label)
      },
      addTable() {
        this.tables.push(emptyTable())
      },
      removeTable(i) {
        this.tables.splice(i, 1)
      },
      /** Hazır tablo, ona bağlanan başka seçili tablo varken çıkarılamaz. */
      neededBy(r) {
        return this.ready.filter((x) => x !== r && x.on && linksOf(x.definition).includes(r.definition.name)).map((x) => x.definition.pluralLabel)
      },
      /** Bağlandığı tablolar da eklenir. */
      readyToggled(r) {
        if (!r.on) return
        for (const name of linksOf(r.definition)) {
          const parent = this.ready.find((x) => x.definition.name === name)
          if (parent && !parent.on) {
            parent.on = true
            this.readyToggled(parent)
          }
        }
      },
      /** Metnin nasıl anlaşıldığı; yazdıkça altında görünür. */
      understood(text) {
        const names = [...this.ready.filter((r) => r.on).map((r) => r.definition.label), ...this.tables.map((t) => t.label)].filter(Boolean)
        const kinds = { text: __('metin'), textarea: __('uzun metin'), int: __('tam sayı'), decimal: __('sayı'), money: __('tutar'), date: __('tarih'), bool: __('evet / hayır'), select: __('seçim'), relation: __('bağlantı') }
        const formats = { email: __('e-posta'), phone: __('telefon'), url: __('web adresi'), time: __('saat') }
        return parseFieldLines(text, [...names.map((n) => ({ names: [n], target: slug(n) })), USER]).map((f) => ({ label: f.label, kind: formats[f.format] || kinds[f.type], required: f.required, link: f.type === 'relation' }))
      },
      flowOf(t) {
        return parseFlow(t.flow)
      },
      get count() {
        return this.ready.filter((r) => r.on).length + this.tables.length
      },
      payload() {
        const h = this.head
        const module = h.id.trim()
        return {
          module: { id: module, name: h.label.trim(), description: h.description.trim(), iconShape: h.iconShape, iconColor: h.iconColor },
          entities: programEntities({ module, from: this.from, ready: this.ready, tables: this.tables.filter((t) => t.label.trim() || t.fields.trim()) }),
          overview: this.overview,
        }
      },
    })
  )
}
