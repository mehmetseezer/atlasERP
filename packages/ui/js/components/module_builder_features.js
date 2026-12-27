/**
 * Module builder düzenleyicisinin otomasyon ve görünüm bölümü: yayımlanan olaylar, bildirimler, hatırlatmalar,
 * geçmiş, kendi kayıtları kuralı, pano, takvim, ölçüler ve bağlı kayda göre zorunlu alanlar. axModuleBuilder'a
 * katılır. Alan, düğme ve ölçülere anahtarla bağlanır: adı değişince bağ kopmaz, silinen alan tanıma yazılmaz.
 *
 * Tetikleyici: 'create', 'step:<düğme anahtarı>' ya da 'change:<alan anahtarı>'.
 * Tutar: 'total:<anahtar>', 'field:<alan anahtarı>' ya da 'measure:<ölçü anahtarı>'.
 */
import { __ } from '../lib/i18n.js'
let counter = 0
const key = () => `f${++counter}`
const USER = 'base.user'
const NUMERIC = ['int', 'decimal', 'money']
const titled = (name, text) => (text.trim() ? { [name]: text.trim() } : {})

export const featureState = () => ({
  publishes: [],
  notifies: [],
  reminders: [],
  timeline: false,
  customFields: false,
  customFieldsExisting: false,
  ownership: { on: false, existing: false, field: '' },
  board: { on: false, by: '', order: '', amount: '', fields: [], states: [], label: '' },
  calendar: { on: false, date: '', label: '' },
  measures: [],
  requiredBy: { on: false, field: '', rules: [] },
})

export const featureMethods = {
  isUser: (f) => f.type === 'relation' && f.target === USER,
  choice: (f) => ({ value: f.key, label: f.label || f.name }),
  namesOf(keys) {
    return keys.map((k) => this.fieldName(k)).filter(Boolean)
  },
  keysOf(names) {
    return (names || []).map((n) => this.fieldKey(n)).filter(Boolean)
  },

  // --- Seçenekler ---
  userFields() {
    return this.fields.filter((f) => f.name && this.isUser(f) && this.isOpen(f))
  },
  dateFields() {
    return this.fields.filter((f) => f.name && f.type === 'date' && this.isOpen(f))
  },
  triggers() {
    return [
      { value: 'create', label: __('Kayıt açılınca') },
      ...(this.hasMachine ? this.transitions.map((t) => ({ value: `step:${t.key}`, label: __('Düğme: {id}', { id: t.label || t.id }) })) : []),
      ...this.fields.filter((f) => f.name && !['number', 'secret'].includes(f.type) && this.isOpen(f)).map((f) => ({ value: `change:${f.key}`, label: __('Değişince: {name}', { name: f.label || f.name }) })),
    ]
  },
  triggerFrom(on) {
    if (on.startsWith('change:')) return `change:${this.fieldKey(on.slice(7))}`
    const step = this.transitions.find((t) => t.id === on)
    return step ? `step:${step.key}` : 'create'
  },
  triggerText(value) {
    const [kind, k] = value.split(':')
    if (kind === 'change') return this.fieldName(k) ? `change:${this.fieldName(k)}` : ''
    if (kind === 'step') return (this.hasMachine && this.transitions.find((t) => t.key === k)?.id.trim()) || ''
    return 'create'
  },
  eventFields() {
    const totals = this.hasLines ? this.totalChoices.filter((c) => this.totals[c.key]).map((c) => ({ value: `total:${c.key}`, label: this.totals[c.key].label || c.label })) : []
    return [...totals, ...this.fields.filter((f) => f.name && f.type !== 'secret' && this.isOpen(f)).map((f) => ({ value: `field:${f.key}`, label: f.label || f.name }))]
  },
  amounts(withMeasures = true) {
    const totals = this.hasLines ? this.totalChoices.filter((c) => this.totals[c.key]).map((c) => ({ value: `total:${c.key}`, label: this.totals[c.key].label || c.label })) : []
    return [
      ...totals,
      ...this.fields.filter((f) => f.name && NUMERIC.includes(f.type) && this.isOpen(f)).map((f) => ({ value: `field:${f.key}`, label: f.label || f.name })),
      ...(withMeasures ? this.measures.filter((m) => m.name.trim()).map((m) => ({ value: `measure:${m.key}`, label: m.label || m.name })) : []),
    ]
  },
  amountText(value) {
    const [kind, k] = value.split(':')
    if (kind === 'total') return this.hasLines && this.totals[k] ? this.totalName(k) : ''
    if (kind === 'measure') return this.measures.find((m) => m.key === k)?.name.trim() || ''
    return this.fieldName(k)
  },
  amountFrom(name) {
    if (!name) return ''
    const total = this.totalChoices.find((c) => this.totals[c.key] && this.totalName(c.key) === name)
    if (total) return `total:${total.key}`
    const measure = this.measures.find((m) => m.name === name)
    return measure ? `measure:${measure.key}` : `field:${this.fieldKey(name)}`
  },

  // --- Bağlı kayıttan gelen değer ---
  canCopy(f) {
    return !f.required && !f.readOnly && !f.show.on && ['text', 'textarea', 'int', 'decimal', 'money', 'date', 'relation'].includes(f.type)
  },
  copyFields(f) {
    return this.linkFields().filter((x) => x.key !== f.key && x.target !== this.head.name)
  },
  copyText(f) {
    const link = f.copy.on && this.canCopy(f) && this.fieldName(f.copy.field)
    return link && f.copy.source ? `${link}.${f.copy.source}` : undefined
  },
  /** Zorunluluk işareti olarak kullanılabilen evet/hayır alanları */
  flagsOf(fieldKey) {
    const f = this.fields.find((x) => x.key === fieldKey)
    return (f && this.relations.find((r) => r.target === f.target)?.flags) || []
  },
  flagFields() {
    return this.fields.filter((f) => f.type === 'relation' && f.target !== this.head.name && this.flagsOf(f.key).length)
  },

  // --- Pano ---
  boardLinks() {
    return this.fields.filter((f) => f.type === 'relation' && f.target && !f.target.includes('.') && f.target !== this.head.name && this.isOpen(f))
  },
  boardToggled() {
    if (this.board.on) this.board.by ||= this.hasMachine ? 'status' : this.boardLinks()[0]?.key || ''
  },
  boardFields() {
    return this.fields.filter((f) => f.name && f.type !== 'textarea' && this.isOpen(f))
  },

  // --- Ekleme ---
  addPublish() {
    this.publishes.push({ key: key(), existing: false, event: '', on: 'create', fields: [] })
  },
  addNotify() {
    this.notifies.push({ key: key(), id: '', on: 'create', to: this.userFields().slice(0, 1).map((f) => f.key), title: '' })
  },
  addReminder() {
    this.reminders.push({ key: key(), id: '', date: this.dateFields()[0]?.key || '', to: this.userFields().slice(0, 1).map((f) => f.key), title: '', days: '0', states: [] })
  },
  addMeasure() {
    const [left, right] = this.amounts(false)
    this.measures.push({ key: key(), auto: true, name: '', label: '', left: left?.value || '', right: right?.value || '', op: 'times', percent: false })
  },
  measureLabelChanged(m) {
    if (m.auto) m.name = this.nameFrom(m.label)
  },
  addRule() {
    this.requiredBy.rules.push({ key: key(), flag: '', field: '' })
  },

  // --- Tanım ---
  loadFeatures(d) {
    for (const f of this.fields) {
      const from = d.fields.find((x) => x.name === f.name)?.copyFrom
      if (!from) continue
      const at = from.indexOf('.')
      f.copy = { on: true, field: this.fieldKey(from.slice(0, at)), source: from.slice(at + 1) }
    }
    this.measures = (d.measures || []).map((m) => ({ key: key(), auto: false, name: m.name, label: m.label || '', left: this.amountFrom(m.left), right: this.amountFrom(m.right), op: m.op || 'times', percent: Boolean(m.percent) }))
    this.publishes = (d.publishes || []).map((p) => ({ key: key(), existing: true, event: p.event, on: this.triggerFrom(p.on), fields: (p.fields || []).map((n) => this.amountFrom(n)) }))
    this.notifies = (d.notifies || []).map((n) => ({ key: key(), id: n.id, on: this.triggerFrom(n.on), to: this.keysOf(n.to), title: n.title }))
    this.reminders = (d.reminders || []).map((r) => ({ key: key(), id: r.id, date: this.fieldKey(r.date), to: this.keysOf(r.to), title: r.title, days: String(r.days ?? 0), states: this.stateKeys(r.states) }))
    this.timeline = Boolean(d.timeline)
    this.customFields = this.customFieldsExisting = Boolean(d.customFields)
    if (d.ownership) this.ownership = { on: true, existing: true, field: this.fieldKey(d.ownership.field) }
    if (d.board) {
      const b = d.board
      this.board = {
        on: true,
        by: b.by === 'status' ? 'status' : this.fieldKey(b.by),
        order: b.order || '',
        amount: this.amountFrom(b.amount),
        fields: this.keysOf(b.fields),
        states: this.stateKeys(b.states),
        label: b.label || '',
      }
    }
    if (d.calendar) this.calendar = { on: true, date: this.fieldKey(d.calendar.date), label: d.calendar.label || '' }
    if (d.requiredBy) {
      const rules = Object.entries(d.requiredBy.rules).map(([flag, name]) => ({ key: key(), flag, field: this.fieldKey(name) }))
      this.requiredBy = { on: true, field: this.fieldKey(d.requiredBy.field), rules }
    }
  },
  stateKeys(ids) {
    return (ids || []).map((id) => this.states.find((s) => s.id === id)?.key).filter(Boolean)
  },
  stateIds(keys) {
    const ids = this.hasMachine ? this.states.filter((s) => keys.includes(s.key)).map((s) => s.id.trim()) : []
    return ids.length ? { states: ids } : {}
  },
  featuresPayload() {
    const { board, calendar, ownership, requiredBy } = this
    const list = (name, items) => (items.length ? { [name]: items } : {})
    const by = board.by === 'status' ? 'status' : this.fieldName(board.by)
    return {
      ...list('publishes', this.publishes.map((p) => {
        const fields = p.fields.map((v) => this.amountText(v)).filter(Boolean)
        return { event: p.event.trim(), on: this.triggerText(p.on), ...(fields.length ? { fields } : {}) }
      })),
      ...list('notifies', this.notifies.map((n) => ({ id: n.id.trim(), on: this.triggerText(n.on), to: this.namesOf(n.to), title: n.title.trim() }))),
      ...list('reminders', this.reminders.map((r) => {
        const days = String(r.days).trim()
        return { id: r.id.trim(), date: this.fieldName(r.date), to: this.namesOf(r.to), title: r.title.trim(), ...(days && days !== '0' ? { days: Number(days) } : {}), ...this.stateIds(r.states) }
      })),
      ...(this.timeline ? { timeline: true } : {}),
      ...(ownership.on ? { ownership: { field: this.fieldName(ownership.field), ...this.teamPayload() } } : {}),
      ...(board.on
        ? {
            board: {
              by,
              ...(by !== 'status' && board.order ? { order: board.order } : {}),
              ...(this.amountText(board.amount) ? { amount: this.amountText(board.amount) } : {}),
              ...(this.namesOf(board.fields).length ? { fields: this.namesOf(board.fields) } : {}),
              ...this.stateIds(board.states),
              ...titled('label', board.label),
            },
          }
        : {}),
      ...(requiredBy.on ? { requiredBy: { field: this.fieldName(requiredBy.field), rules: Object.fromEntries(requiredBy.rules.filter((r) => r.flag).map((r) => [r.flag, this.fieldName(r.field)])) } } : {}),
      ...list('measures', this.measures.map((m) => ({ name: m.name.trim(), ...titled('label', m.label), left: this.amountText(m.left), right: this.amountText(m.right), ...(m.op === 'times' ? {} : { op: m.op }), ...(m.percent && m.op === 'times' ? { percent: true } : {}) }))),
      ...(calendar.on ? { calendar: { date: this.fieldName(calendar.date), ...titled('label', calendar.label) } } : {}),
      ...(this.customFields ? { customFields: true } : {}),
    }
  },
}
