/**
 * Modül Oluşturucu · alanlar arası kurallar (ADR-0058): kaydederken denetlenen kontroller, düğmenin çalışma koşulları ve
 * düğmenin doldurduğu alanlar. Alanlara anahtarla bağlanır; silinen alanın kuralı tanıma yazılmaz.
 */
import { __ } from '../lib/i18n.js'
let counter = 0
const key = () => `c${++counter}`
const NUMERIC = ['int', 'decimal', 'money']
const TEXT = ['text', 'code', 'number']
const OPS = [
  { value: 'filled', label: __('dolu olmalı') },
  { value: 'empty', label: __('boş olmalı') },
  { value: 'eq', label: __('eşit olmalı') },
  { value: 'ne', label: __('farklı olmalı') },
  { value: 'gt', label: __('büyük olmalı'), date: __('sonra olmalı') },
  { value: 'gte', label: __('küçük olamaz'), date: __('önce olamaz') },
  { value: 'lt', label: __('küçük olmalı'), date: __('önce olmalı') },
  { value: 'lte', label: __('büyük olamaz'), date: 'sonra olamaz' },
]
const ORDERED = ['gt', 'gte', 'lt', 'lte']
const family = (f) => (NUMERIC.includes(f.type) ? 'number' : TEXT.includes(f.type) ? 'text' : f.type === 'relation' ? `relation:${f.target}` : f.type)
const nameOf = (f) => f.label || f.name

export const checkState = () => ({ checks: [] })

export const checkMethods = {
  loadChecks(d) {
    this.checks = (d.checks || []).map((c) => ({ ...this.ruleFrom(c), when: { on: Boolean(c.when), by: this.fieldKey(c.when?.field), values: c.when?.values || [] } }))
  },
  ruleFrom(c = {}) {
    return { key: key(), field: this.fieldKey(c.field), op: c.op || '', against: c.other ? 'field' : 'value', other: this.fieldKey(c.other), value: c.value || '', message: c.message || '' }
  },
  /** Düğmenin koşulları ve doldurduğu alanlar */
  conditionsFrom(t = {}) {
    return {
      when: (t.when || []).map((c) => this.ruleFrom(c)),
      fills: Object.entries(t.set || {}).map(([name, raw]) => ({ key: key(), field: this.fieldKey(name), ...this.fillFrom(raw) })).filter((s) => s.field),
    }
  },
  fillFrom(raw) {
    if (raw === '$today') return { source: 'today', text: '' }
    if (raw === '$me') return { source: 'me', text: '' }
    if (raw.startsWith('$')) return { source: `field:${this.fieldKey(raw.slice(1))}`, text: '' }
    return raw === '' ? { source: 'clear', text: '' } : { source: 'const', text: raw }
  },

  // --- Kontrol ve koşul ---
  ruleFields() {
    return this.fields.filter((f) => f.name.trim() && f.type !== 'secret' && this.isOpen(f))
  },
  ruleField(r) {
    return this.fields.find((f) => f.key === r.field)
  },
  opsOf(r) {
    const f = this.ruleField(r)
    if (!f) return []
    const fits = (op) => {
      if (op === 'filled' || op === 'empty') return f.type !== 'bool'
      return f.type !== 'textarea' && (!ORDERED.includes(op) || NUMERIC.includes(f.type) || f.type === 'date')
    }
    return OPS.filter((o) => fits(o.value)).map((o) => ({ value: o.value, label: (f.type === 'date' && o.date) || o.label }))
  },
  ruleFieldChanged(r) {
    if (!this.opsOf(r).some((o) => o.value === r.op)) r.op = this.opsOf(r)[0]?.value || ''
    Object.assign(r, { other: '', value: '', against: this.ruleField(r)?.type === 'relation' ? 'field' : 'value' })
  },
  needsRight: (r) => Boolean(r.op) && r.op !== 'filled' && r.op !== 'empty',
  otherFields(r) {
    const f = this.ruleField(r)
    return f ? this.ruleFields().filter((x) => x !== f && x.type !== 'textarea' && family(x) === family(f)) : []
  },
  /** Seçilebilen sabit değerler; boşsa değer yazılır. */
  ruleValues(f) {
    if (f?.type === 'bool') return [{ value: 'true', label: __('Evet') }, { value: 'false', label: __('Hayır') }]
    return f?.type === 'select' ? f.options.filter((o) => o.value).map((o) => ({ value: o.value, label: o.label || o.value })) : []
  },
  addCheck() {
    // En sık kullanılan kontrol: iki tarihin sırası.
    const dates = this.ruleFields().filter((f) => f.type === 'date' && !f.readOnly)
    const given = dates.length > 1 ? { field: dates[1].key, op: 'gte', against: 'field', other: dates[0].key } : {}
    this.checks.push({ ...this.ruleFrom(), ...given, when: { on: false, by: '', values: [] } })
  },
  checkScopes() {
    return this.ruleFields().filter((f) => ['select', 'bool'].includes(f.type))
  },
  scopeValues(c) {
    return this.ruleValues(this.fields.find((f) => f.key === c.when.by))
  },
  /** Kuralın okunuşu: "Bitiş tarihi, Başlangıç tarihi: önce olamaz" */
  ruleText(r) {
    const f = this.ruleField(r)
    const op = this.opsOf(r).find((o) => o.value === r.op)
    if (!f || !op) return ''
    if (!this.needsRight(r)) return `${nameOf(f)} ${op.label}.`
    const other = this.fields.find((x) => x.key === r.other)
    const value = this.ruleValues(f).find((v) => v.value === r.value)?.label ?? (r.value === 'today' ? __('bugün') : r.value)
    const right = r.against === 'field' ? other && nameOf(other) : value
    return right ? `${nameOf(f)} (${right}) ${op.label}.` : ''
  },
  rulePayload(r) {
    const field = this.fieldName(r.field)
    if (!field || !r.op || !this.ruleFields().some((f) => f.key === r.field)) return undefined
    const right = !this.needsRight(r) ? {} : r.against === 'field' ? { other: this.fieldName(r.other) } : { value: this.value(this.ruleField(r), r.value) }
    // Karşılaştırılan alan silindiyse kural düşer.
    if (right.other === '') return undefined
    return { field, op: r.op, ...right, ...(r.message.trim() ? { message: r.message.trim() } : {}) }
  },
  checksPayload() {
    const checks = this.checks.flatMap((c) => {
      const rule = this.rulePayload(c)
      const by = c.when.on && this.fieldName(c.when.by)
      const known = this.scopeValues(c).map((v) => v.value)
      return rule ? [{ ...rule, ...(by ? { when: { field: by, values: c.when.values.filter((v) => known.includes(v)) } } : {}) }] : []
    })
    return checks.length ? { checks } : {}
  },

  // --- Düğmenin doldurduğu alanlar ---
  fillable(t) {
    const used = new Set([...t.asks.map((a) => a.field), ...t.fills.map((s) => s.field), t.call.on ? t.call.result : ''])
    const unique = new Set(this.uniques.flatMap((u) => u.fields))
    return this.ruleFields().filter((f) => !['code', 'number'].includes(f.type) && !f.show.on && !used.has(f.key) && !unique.has(f.key) && this.fillSources(f).length)
  },
  fillSources(f) {
    if (!f) return []
    if (this.ownership.on && this.ownership.field === f.key) return [{ value: 'me', label: __('Düğmeye basan kişi') }]
    const same = f.min || f.max ? [] : this.ruleFields().filter((x) => x !== f && x.type === f.type && (x.type !== 'relation' || x.target === f.target) && !['select', 'code', 'number'].includes(x.type) && (!f.required || x.required || f.type === 'bool'))
    return [
      ...(f.type === 'date' ? [{ value: 'today', label: __('Bugün') }] : []),
      ...(this.isUser(f) ? [{ value: 'me', label: __('Düğmeye basan kişi') }] : []),
      ...(f.type === 'relation' ? [] : [{ value: 'const', label: __('Sabit değer') }]),
      ...same.map((x) => ({ value: `field:${x.key}`, label: __('Alan: {nameOf}', { nameOf: nameOf(x) }) })),
      ...(f.required || f.type === 'bool' ? [] : [{ value: 'clear', label: __('Boşalt') }]),
    ]
  },
  addFill(t, fieldKey) {
    const f = this.fields.find((x) => x.key === fieldKey)
    if (f) t.fills.push({ key: key(), field: f.key, source: this.fillSources(f)[0].value, text: this.ruleValues(f)[0]?.value || '' })
  },
  fillText(s) {
    if (s.source === 'today') return '$today'
    if (s.source === 'me') return '$me'
    if (s.source === 'clear') return ''
    if (s.source === 'const') return this.value(this.ruleField(s), s.text)
    const name = this.fieldName(s.source.slice('field:'.length))
    return name ? `$${name}` : undefined
  },
  conditionsPayload(t) {
    const when = t.when.map((r) => this.rulePayload(r)).filter(Boolean)
    const set = Object.fromEntries(t.fills.map((s) => [this.fieldName(s.field), this.fillText(s)]).filter(([name, v]) => name && v !== undefined))
    return { ...(when.length ? { when } : {}), ...(Object.keys(set).length ? { set } : {}) }
  },
}
