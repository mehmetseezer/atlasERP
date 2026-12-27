/** Module builder · alan ve düğme kuralları: salt okunur, sınır, koşullu görünürlük, düğmenin sorduğu bilgiler. */
import { __ } from '../lib/i18n.js'
const NUMERIC = ['int', 'decimal', 'money']

export const fieldRules = (input = {}) => ({
  readOnly: Boolean(input.readOnly),
  min: input.min || '',
  max: input.max || '',
  /** `by` alanın anahtarıdır; adı değişince bağ kopmaz. */
  show: { on: Boolean(input.showWhen), by: '', values: input.showWhen?.values || [], required: Boolean(input.showWhen?.required) },
  /** Ek ayarlar satırı açık */
  more: Boolean(input.help || input.section || input.readOnly || input.min || input.max || input.showWhen || input.permission),
})

export const ruleMethods = {
  loadRules(d) {
    for (const f of this.fields) {
      const when = d.fields.find((x) => x.name === f.name)?.showWhen
      if (when) f.show.by = this.fieldKey(when.field)
    }
  },
  isNumeric: (f) => NUMERIC.includes(f.type),

  // --- Alan ---
  canReadOnly(f) {
    return !['number', 'code', 'secret'].includes(f.type) && !f.copy.on
  },
  readOnlyChanged(f) {
    if (!f.readOnly) return
    f.required = f.show.required = false
    if (['today', 'me'].includes(f.default)) f.default = ''
  },
  /** Koşulun bakabileceği alanlar: her zaman görünen seçim listesi ve evet/hayır */
  conditionFields(f) {
    return this.fields.filter((x) => x !== f && x.name && ['select', 'bool'].includes(x.type) && this.isOpen(x) && !x.readOnly && !x.show.on)
  },
  canCondition(f) {
    if (['number', 'code'].includes(f.type) || f.copy.on || f.guard.on) return false
    // Başka alanın koşulu olan alan gizlenemez.
    return !this.fields.some((x) => x.show.on && x.show.by === f.key)
  },
  conditionToggled(f) {
    if (!f.show.on) return
    f.show.required = f.required && f.type !== 'bool'
    f.required = false
    if (!f.show.by) f.show.by = this.conditionFields(f)[0]?.key || ''
    this.conditionChanged(f)
  },
  conditionChanged(f) {
    const first = this.conditionValues(f)[0]
    f.show.values = first ? [first.value] : []
  },
  conditionValues(f) {
    const by = this.fields.find((x) => x.key === f.show.by)
    if (!by) return []
    if (by.type === 'bool') return [{ value: 'true', label: __('Evet') }, { value: 'false', label: __('Hayır') }]
    return by.options.filter((o) => o.value).map((o) => ({ value: o.value, label: o.label || o.value }))
  },
  /** Yalnızca başlık alanlarında gönderilir; sınırlar satır ve ayar alanlarında da vardır. */
  rulesPayload(f) {
    const limits = NUMERIC.includes(f.type) ? { min: this.limit(f.min), max: this.limit(f.max) } : {}
    if (this.kind !== 'entity' || !this.fields.includes(f)) return limits
    const known = this.conditionValues(f).map((v) => v.value)
    return {
      ...limits,
      readOnly: f.readOnly && this.canReadOnly(f),
      permission: this.guardText(f),
      showWhen: f.show.on ? { field: this.fieldName(f.show.by), values: f.show.values.filter((v) => known.includes(v)), ...(f.show.required ? { required: true } : {}) } : undefined,
    }
  },
  limit: (raw) => String(raw ?? '').trim().replace(',', '.'),

  // --- Düğme ---
  asksFrom(t = {}) {
    const asks = (t.ask || []).map((a) => ({ field: this.fieldKey(a.field), required: Boolean(a.required) }))
    return { asks: asks.filter((a) => a.field) }
  },
  askable(t) {
    return this.fields.filter((f) => f.name && !['number', 'code', 'secret'].includes(f.type) && !f.show.on && this.isOpen(f) && !(this.ownership.on && this.ownership.field === f.key) && !(f.type === 'relation' && f.target === this.head.name) && !t.asks.some((a) => a.field === f.key))
  },
  addAsk(t, fieldKey) {
    const f = this.fields.find((x) => x.key === fieldKey)
    if (f) t.asks.push({ field: f.key, required: f.type !== 'bool' })
  },
  askField(a) {
    return this.fields.find((f) => f.key === a.field) || { label: '', type: '' }
  },
  asksPayload(t) {
    const ask = t.asks.filter((a) => this.fieldName(a.field)).map((a) => ({ field: this.fieldName(a.field), ...(a.required && this.askField(a).type !== 'bool' ? { required: true } : {}) }))
    return ask.length ? { ask } : {}
  },
}
